"""Resmi aylik TR TUFE ve ABD CPI cron Poka-Yoke birim testleri."""

from __future__ import annotations

import unittest
from decimal import Decimal

from cron.enflasyon_cpi import (
    CpiPoint,
    compute_monthly_pct,
    fetch_cpi_series,
    is_monthly_change_plausible,
    parse_fred_cpi_csv,
    run_cpi_pipeline,
)


class EnflasyonCpiTest(unittest.TestCase):
    def test_valid_fred_csv_parses_and_computes_monthly_pct(self) -> None:
        csv_body = (
            "observation_date,CPIAUCSL\n"
            "2019-12-01,258.203\n"
            "2020-01-01,258.820\n"
            "2020-02-01,259.248\n"
            "2020-03-01,.\n"
            "2020-04-01,256.092\n"
        ).encode("utf-8")

        points, rejected = parse_fred_cpi_csv(
            csv_body,
            series_code="US_CPI",
            source="fred_bls_cpiaucsl",
            min_period_ym="2020-01",
        )

        self.assertEqual(rejected, 1)  # 2020-03 '.' reddedildi
        self.assertEqual([p.period_ym for p in points], ["2020-01", "2020-02", "2020-04"])
        self.assertEqual(points[0].index_value, Decimal("258.820000"))
        self.assertEqual(points[0].monthly_pct, compute_monthly_pct(Decimal("258.203000"), Decimal("258.820000")))
        self.assertEqual(points[1].monthly_pct, compute_monthly_pct(Decimal("258.820000"), Decimal("259.248000")))

    def test_poka_yoke_rejects_zero_negative_nan_and_extreme_jumps(self) -> None:
        csv_body = (
            "DATE,TURCPIALLMINMEI\n"
            "2025-01-01,2800.00\n"
            "2025-02-01,0\n"
            "2025-03-01,-150\n"
            "2025-04-01,NaN\n"
            "2025-05-01,4200.00\n"  # +%50 mantiksiz sicrama -> red
            "2025-06-01,2400.00\n"  # -%14.28 mantiksiz dusus -> red
            "2025-07-01,2884.00\n"  # +%3.00 gecerli
        ).encode("utf-8")

        points, rejected = parse_fred_cpi_csv(
            csv_body,
            series_code="TR_CPI",
            source="fred_tuik_turcpi",
            min_period_ym="2025-01",
        )

        self.assertEqual(rejected, 5)
        self.assertEqual([p.period_ym for p in points], ["2025-01", "2025-07"])
        self.assertEqual(points[1].monthly_pct, Decimal("3.0000"))

    def test_poka_yoke_never_overwrites_existing_point_with_corrupt_jump(self) -> None:
        existing = {
            "2025-02": CpiPoint(
                series_code="TR_CPI",
                period_ym="2025-02",
                index_value=Decimal("2880.000000"),
                monthly_pct=Decimal("2.8571"),
                source="neon",
            )
        }
        csv_body = (
            "observation_date,TURCPIALLMINMEI\n"
            "2025-01-01,2800.00\n"
            "2025-02-01,9999.00\n"  # bozuk sicrama -> mevcut 2880 ezilmez
            "2025-03-01,2937.60\n"  # 2880'e gore +%2.00 gecerli
        ).encode("utf-8")

        points, rejected = parse_fred_cpi_csv(
            csv_body,
            series_code="TR_CPI",
            source="fred_tuik_turcpi",
            existing_by_ym=existing,
            min_period_ym="2025-01",
        )

        self.assertEqual(rejected, 1)
        self.assertEqual([p.period_ym for p in points], ["2025-01", "2025-03"])
        self.assertEqual(points[1].monthly_pct, Decimal("2.0000"))

    def test_empty_or_network_error_returns_safe_empty_result(self) -> None:
        def failing_fetcher(_url: str, _timeout: float, _headers: object) -> bytes:
            raise TimeoutError("timed out")

        res = fetch_cpi_series("US_CPI", fetcher=failing_fetcher)
        self.assertEqual(res.points, [])
        self.assertEqual(res.error, "timeout")

        empty_res = fetch_cpi_series("TR_CPI", fetcher=lambda _u, _t, _h: b"observation_date,VAL\n")
        self.assertEqual(empty_res.points, [])
        self.assertEqual(empty_res.error, "empty_or_invalid_series")

    def test_monthly_plausibility_bounds(self) -> None:
        self.assertTrue(is_monthly_change_plausible(Decimal("25.0000")))
        self.assertTrue(is_monthly_change_plausible(Decimal("-10.0000")))
        self.assertFalse(is_monthly_change_plausible(Decimal("25.0001")))
        self.assertFalse(is_monthly_change_plausible(Decimal("-10.0001")))

    def test_dry_run_pipeline_collects_both_series(self) -> None:
        def mock_fetcher(url: str, _timeout: float, _headers: object) -> bytes:
            if "TURCPIALLMINMEI" in url:
                return b"observation_date,TURCPIALLMINMEI\n2026-10-01,4124.38\n2026-11-01,4168.50\n"
            return b"observation_date,CPIAUCSL\n2026-10-01,332.98\n2026-11-01,333.85\n"

        summary = run_cpi_pipeline(dry_run=True, fetcher=mock_fetcher)
        self.assertTrue(summary["dry_run"])
        self.assertEqual(summary["series"]["TR_CPI"]["latest_period"], "2026-11")
        self.assertEqual(summary["series"]["US_CPI"]["latest_period"], "2026-11")
        self.assertIsNone(summary["series"]["TR_CPI"]["error"])
        self.assertIsNone(summary["series"]["US_CPI"]["error"])


if __name__ == "__main__":
    unittest.main()

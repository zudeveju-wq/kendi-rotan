# KOD_HARITASI.md

> Bu dosya `python scripts/kod_haritasi_uret.py` tarafindan otomatik uretilir.

## Route Haritasi

- `API /api/health` -> `src/app/api/health/route.ts`
- `API /api/vault` -> `src/app/api/vault/route.ts`
- `Sayfa /` -> `src/app/page.tsx`

## Moduller ve Semboller

- `scripts/kalite_kapisi.ps1` (23 satir): _sembol yok_
- `scripts/kanca_koruma.py` (153 satir): `main`
- `scripts/kod_haritasi_uret.py` (97 satir): `harita_uret`, `main`
- `src/app/api/health/route.ts` (14 satir): `GET`
- `src/app/api/vault/route.ts` (140 satir): `GET`, `POST`
- `src/app/layout.tsx` (42 satir): `metadata`, `viewport`
- `src/app/manifest.ts` (55 satir): _sembol yok_
- `src/app/page.tsx` (5 satir): _sembol yok_
- `src/components/charts/FinancialChartCard.tsx` (109 satir): `FinancialChartCardProps`, `FinancialChartCard`
- `src/components/charts/LightweightMarketChart.tsx` (341 satir): `LightweightMarketChartProps`, `LightweightMarketChart`
- `src/components/charts/useCryptoLiveFeed.ts` (214 satir): `CryptoStreamSymbol`, `CryptoFeedStatus`, `CryptoAssetFallback`, `NEON_CRYPTO_FALLBACK_CACHE`, `UseCryptoLiveFeedResult`, `useCryptoLiveFeed`
- `src/components/dashboard/Faz3Dashboard.tsx` (386 satir): `AppTab`, `Faz3Dashboard`
- `src/components/dashboard/FinancialXRayCard.tsx` (124 satir): `FinancialXRayCardProps`, `FinancialXRayCard`
- `src/components/dashboard/OverviewTab.tsx` (200 satir): `OverviewTabProps`, `OverviewTab`
- `src/components/dashboard/SupportFooter.tsx` (53 satir): `SupportFooter`
- `src/components/dashboard/portfolioStoreDefaults.ts` (110 satir): `DisplayCurrency`, `StoredAppState`, `STORAGE_KEY`, `SSR_PLACEHOLDER_DEVICE_ID`, `createDefaultState`
- `src/components/dashboard/usePortfolioStore.ts` (348 satir): `convertTryToDisplay`, `usePortfolioStore`
- `src/components/entry/ImportIssuePanel.tsx` (36 satir): `ImportIssuePanel`
- `src/components/entry/QuickEntryPanel.tsx` (120 satir): `QuickEntryPanelProps`, `QuickEntryPanel`
- `src/components/entry/localImportVault.ts` (54 satir): `sealVaultImportPlan`
- `src/components/fire/FireAndCashflowPanel.tsx` (223 satir): `FireAndCashflowPanelProps`, `FireAndCashflowPanel`
- `src/components/portfolio/AssetAllocationCard.tsx` (113 satir): `AssetAllocationCardProps`, `AssetAllocationCard`
- `src/components/portfolio/PortfolioManagerCard.tsx` (188 satir): `PortfolioManagerCardProps`, `PortfolioManagerCard`
- `src/components/portfolio/TrCalculatorsPanel.tsx` (379 satir): `TrCalculatorsPanel`
- `src/components/portfolio/TrMarketSummaryCard.tsx` (96 satir): `TrMarketSummaryCardProps`, `TrMarketSummaryCard`
- `src/components/privacy/MaskedAmount.tsx` (94 satir): `MaskedAmountProps`, `MaskedAmount`, `MaskedMetricProps`, `MaskedMetric`
- `src/components/privacy/PrivacyAndBackupSheet.tsx` (391 satir): `PrivacyAndBackupSheetProps`, `PrivacyAndBackupSheet`
- `src/components/privacy/PrivacyProvider.tsx` (135 satir): `PRIVACY_STORAGE_KEY`, `PrivacyContextValue`, `PrivacyProviderProps`, `PrivacyProvider`, `usePrivacy`, `PrivacyToggleButtonProps`, `PrivacyToggleButton`
- `src/components/privacy/VaultConflictBanner.tsx` (59 satir): `VaultConflictInfo`, `VaultConflictBannerProps`, `VaultConflictBanner`
- `src/components/privacy/vaultClient.ts` (272 satir): `VaultSyncResult`, `VaultSyncConflictError`, `generateClientRecoveryCode`, `encryptAndSyncVault`, `createEncryptedBackupDownload`, `fetchAndDecryptVault`, `decryptUploadedBackup`
- `src/components/privacy/vaultRecoveryHelpers.ts` (79 satir): `formatCalmVaultError`, `mergeVaultStates`
- `src/components/pwa/PwaInstallBar.tsx` (77 satir): `PwaInstallBar`
- `src/core/crypto/argon2Block.ts` (127 satir): `BLOCK_UINT32`, `fillArgon2Block`
- `src/core/crypto/argon2id.ts` (285 satir): `Argon2idParams`, `MIN_ARGON2ID_MEMORY_KIB`, `MAX_ARGON2ID_MEMORY_KIB`, `MIN_ARGON2ID_ITERATIONS`, `MAX_ARGON2ID_ITERATIONS`, `MIN_ARGON2ID_PARALLELISM`, `MAX_ARGON2ID_PARALLELISM`, `MIN_ARGON2ID_SALT_BYTES`, `DEFAULT_ARGON2ID_PARAMS`, `validateArgon2idParams`, `argon2idRaw`, `deriveKeyArgon2id`
- `src/core/crypto/blake2b.ts` (215 satir): `blake2b`, `blake2bLong`
- `src/core/crypto/encoding.ts` (143 satir): `utf8ToBytes`, `bytesToUtf8`, `bytesToBase64`, `base64ToBytes`, `getWebCrypto`, `randomBytes`, `concatBytes`, `constantTimeEqual`, `zeroize`, `NonceRegistry`
- `src/core/crypto/envelope.ts` (369 satir): `VaultRecordType`, `PqKemMode`, `PqKemExtension`, `EncryptedEnvelopeV2`, `HybridKemProvider`, `EncryptRecordOptions`, `DecryptRecordOptions`, `validateEncryptedEnvelope`, `encryptVaultRecord`, `decryptVaultRecord`
- `src/core/crypto/errors.ts` (51 satir): `VaultCryptoErrorCode`, `VaultCryptoError`, `ZeroKnowledgeViolationCode`, `ZeroKnowledgeViolationError`
- `src/core/crypto/index.ts` (64 satir): _sembol yok_
- `src/core/crypto/recoveryBackup.ts` (180 satir): `RECOVERY_SCHEMA_V1`, `EncryptedRecoveryBackup`, `ExportEncryptedBackupInput`, `ImportEncryptedBackupResult`, `ImportEncryptedBackupOptions`, `exportEncryptedVaultBackup`, `importEncryptedVaultBackup`
- `src/core/crypto/zeroKnowledgeGuard.ts` (272 satir): `ZeroKnowledgeVaultRequest`, `assertZeroKnowledgeVaultPayload`, `inspectPlaintextLeakage`
- `src/core/db/index.ts` (334 satir): `NumericString`, `AssetMarket`, `CurrencyCode`, `PriceSource`, `DatabaseStatus`, `DeviceRow`, `AssetRow`, `FxRateRow`, `CpiRateRow`, `TransactionRow`, `CashflowRow`, `FireSettingsRow`, `SqlParam`, `SqlQueryResult`, `SqlExecutor`, `NeonHttpConfig`, `getDatabaseStatus`, `parsePositiveNumeric`, `resolveNeonHttpEndpoint`, `createNeonHttpExecutor`, `findFxRateOnOrBefore`, `resolveMarketDelayMetadata`, `recordAssetQuotePokaYoke`
- `src/core/db/vaultRepository.ts` (199 satir): `EncryptedVaultRecordRow`, `VaultVersionConflictError`, `SyncVaultRecordResult`, `insertEncryptedVaultRecord`, `syncEncryptedVaultRecord`, `listEncryptedVaultRecords`
- `src/core/finance/anonymousSession.ts` (188 satir): `EntropySource`, `normalizeRecoveryCode`, `isValidDeviceId`, `isValidRecoveryCode`, `hashRecoveryCode`, `verifyRecoveryCode`, `createAnonymousSession`
- `src/core/finance/assetClasses.ts` (390 satir): `ASSET_CLASSES`, `AssetClass`, `TL_SUB_TYPES`, `TlSubType`, `FUND_SUB_TYPES`, `FundSubType`, `AssetSubType`, `QuoteSourceType`, `AssetClassMetadata`, `AssetHoldingInput`, `AssetHolding`, `SubTypeAllocationItem`, `AssetAllocationItem`, `PortfolioAllocationSummary`, `ASSET_CLASS_LABELS`, `TL_SUB_TYPE_LABELS`, `FUND_SUB_TYPE_LABELS`, `getAssetClassMetadata`, `createAssetHolding`, `summarizeAssetAllocation`, `buildAssetAllocationSeries`
- `src/core/finance/besEngine.ts` (242 satir): `BES_STATE_MATCH_RATE`, `BesContributionInput`, `BesContributionCalculation`, `BesContributionRecordInput`, `BesContributionRecord`, `BesYearSummary`, `BesPortfolioSummaryOptions`, `BesPortfolioSummary`, `getBesVestingRate`, `createBesContributionRecord`, `calculateBesContribution`, `summarizeBesPortfolio`
- `src/core/finance/cashflowEngine.ts` (288 satir): `CashflowType`, `INCOME_CATEGORIES`, `EXPENSE_CATEGORIES`, `IncomeCategory`, `ExpenseCategory`, `CashflowCategory`, `CashflowEntryInput`, `CashflowEntry`, `CashflowSummaryOptions`, `CashflowSummary`, `MonthlyCashflowSummary`, `isValidIsoDate`, `createCashflowEntry`, `summarizeCashflows`, `groupCashflowsByMonth`
- `src/core/finance/chartSeries.ts` (260 satir): `RawSeriesPoint`, `ChartPoint`, `PreparedChartSeries`, `PortfolioSnapshotInput`, `SvgCoordinate`, `SvgLineGeometry`, `sanitizeSeriesPoints`, `buildPortfolioSeries`, `buildFireProgressSeries`, `buildCashflowComparisonSeries`, `computeSvgLineGeometry`
- `src/core/finance/cpiRealReturnEngine.ts` (150 satir): `CpiSeriesPoint`, `RealPortfolioReturnInput`, `RealPortfolioReturnResult`, `calculateRealReturnRate`, `calculateInflationFromCpiIndex`, `compoundMonthlyInflation`, `calculateRealPortfolioReturn`
- `src/core/finance/csvParser.ts` (206 satir): `CellProvenance`, `ImportRawRow`, `normalizeHeaderKey`, `normalizeImportNumber`, `parseCsvToImportRows`
- `src/core/finance/dividendEngine.ts` (238 satir): `DividendRecordInput`, `DividendRecord`, `DividendSymbolBreakdown`, `DividendMonthBreakdown`, `DividendSummaryOptions`, `DividendSummary`, `createDividendRecord`, `calculateDividendYield`, `summarizeDividends`
- `src/core/finance/financialXRay.ts` (100 satir): `FinancialXRayInput`, `FinancialXRayResult`, `calculateFinancialXRay`
- `src/core/finance/fireEngine.ts` (337 satir): `FireProjectionInput`, `FireTimelinePoint`, `FireProjectionResult`, `parseFiniteDecimal`, `calculateFireProjection`, `generateFireTimeline`
- `src/core/finance/importEngine.ts` (225 satir): `ImportTxType`, `ImportMarket`, `ImportedTransaction`, `SkippedDuplicateRow`, `InvalidImportRow`, `ImportBatchOptions`, `ImportBatchResult`, `VaultImportPlan`, `buildImportFingerprint`, `buildImportFileFingerprint`, `buildVaultImportPlan`, `importTransactionsFromRows`, `importTransactionsFromCsv`
- `src/core/finance/importProvenance.ts` (103 satir): `ProvenanceIssueCode`, `ProvenanceIssue`, `formatProvenanceMessage`, `locateFieldCell`, `makeProvenanceIssue`, `findSuspiciousAmountIssue`
- `src/core/finance/importRowValidation.ts` (247 satir): `RowValidationFailure`, `RowValidationSuccess`, `validateImportRow`
- `src/core/finance/index.ts` (318 satir): `DecimalInput`, `toDecimal`, `calculateFireTarget`, `calculateSavingsRate`, `calculateHistoricalUsdCost`
- `src/core/finance/ipoCeilingEngine.ts` (140 satir): `IpoCeilingInput`, `IpoCeilingScenarioRow`, `IpoCeilingResult`, `calculateIpoCeilingScenarios`
- `src/core/finance/marketChartData.ts` (154 satir): `ChartTimeframe`, `ChartViewMode`, `CHART_TIMEFRAMES`, `CHART_VIEW_MODES`, `OhlcPoint`, `buildPortfolioValueHistory`, `buildCryptoHistory`, `updateLatestCandle`
- `src/core/finance/privacyMask.ts` (80 satir): `PRIVACY_MASK`, `formatMoney`, `maskSensitiveValue`, `formatPercentageMetric`
- `src/core/finance/quickEntry.ts` (99 satir): `QUICK_ENTRY_PRESETS`, `QuickEntryKind`, `QuickHoldingDraft`, `NetWorthSnapshot`, `buildQuickHolding`, `createNetWorthSnapshot`, `mergeNetWorthSnapshot`
- `src/core/finance/trValidation.ts` (68 satir): `formatScale`, `requirePositiveDecimal`, `requireNonNegativeDecimal`, `requireUnitRate`, `requireSymbolOrId`, `requireCurrency`, `requireIsoDate`
- `src/core/finance/types.ts` (125 satir): `NumericString`, `MoneyDecimal`, `AssetMarket`, `CurrencyCode`, `TradeSide`, `CostMethod`, `Asset`, `FxRate`, `Trade`, `BuySealInput`, `CostLot`, `PositionBook`, `PortfolioPosition`, `ReleasedCost`, `MarketQuote`, `Valuation`, `BuyResult`, `SellResult`, `TradeResult`, `AnonymousDeviceSession`
- `src/core/finance/usdCostEngine.ts` (387 satir): `QUANTITY_SCALE`, `MONEY_SCALE`, `FX_SCALE`, `PERCENT_SCALE`, `sealBuyCost`, `createPositionBook`, `recordBuy`, `recordSell`, `summarizePosition`, `markToMarket`, `postTrade`
- `tests/android-pwa-uyumluluk.test.ts` (61 satir): _sembol yok_
- `tests/calm-fintech-design.test.ts` (143 satir): _sembol yok_
- `tests/cron-poka-yoke.test.ts` (141 satir): _sembol yok_
- `tests/faz9b-kasa-senkron-ve-kurtarma.test.ts` (368 satir): _sembol yok_
- `tests/finans-motoru.test.ts` (297 satir): _sembol yok_
- `tests/fire-ve-nakit-akisi.test.ts` (258 satir): _sembol yok_
- `tests/grafik-ve-gizlilik.test.ts` (121 satir): _sembol yok_
- `tests/ice-aktarma-provenance.test.ts` (141 satir): _sembol yok_
- `tests/mimari-kurallar.test.ts` (123 satir): _sembol yok_
- `tests/tr-piyasa-modulleri.test.ts` (260 satir): _sembol yok_
- `tests/v2-anayasa-kilidi.test.ts` (134 satir): _sembol yok_
- `tests/varlik-siniflari.test.ts` (265 satir): _sembol yok_
- `tests/vault-ui-ve-api.test.ts` (108 satir): _sembol yok_
- `tests/zk-e2ee-cekirdek.test.ts` (395 satir): _sembol yok_

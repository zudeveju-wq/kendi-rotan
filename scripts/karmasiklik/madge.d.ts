declare module "madge" {
  interface MadgeConfig {
    fileExtensions?: string[];
    tsConfig?: string;
    detectiveOptions?: {
      ts?: { skipTypeImports?: boolean };
      tsx?: { skipTypeImports?: boolean };
    };
  }

  interface MadgeInstance {
    obj(): Record<string, string[]>;
  }

  export default function madge(path: string, config?: MadgeConfig): Promise<MadgeInstance>;
}

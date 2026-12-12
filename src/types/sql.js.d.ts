declare module 'sql.js' {
  export interface SqlJsStatement {
    bind(values?: unknown[]): void;
    step(): boolean;
    getAsObject(): Record<string, unknown>;
    free(): void;
  }

  export interface SqlJsDatabase {
    prepare(statement: string): SqlJsStatement;
    run(statement: string, values?: unknown[]): void;
    exec(statement: string): Array<{ columns: string[]; values: unknown[][] }>;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new () => SqlJsDatabase;
  }

  export interface SqlJsConfig {
    locateFile?: (file: string) => string;
  }

  export default function initSqlJs(config?: SqlJsConfig): Promise<SqlJsStatic>;
}

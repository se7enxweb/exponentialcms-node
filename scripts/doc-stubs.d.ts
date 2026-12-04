// Type stubs for the documentation's code blocks only: NestJS is not a dependency of this package (its helpers are
// structural), so the few NestJS names the NestJS pages use are declared here, with the signatures NestJS documents.
// They make the blocks compile; they do not test NestJS itself. The examples run the helpers on the Express and
// Fastify objects that NestJS's two platforms hand a controller.

declare module '@nestjs/common' {
  export function Controller(prefix?: string): ClassDecorator;
  export function Get(path?: string): MethodDecorator;
  export function Post(path?: string): MethodDecorator;
  export function Req(): ParameterDecorator;
  export function Res(options?: { passthrough?: boolean }): ParameterDecorator;
  export function Injectable(): ClassDecorator;
  export type RawBodyRequest<T> = T & { rawBody?: Buffer };
  export class Logger {
    constructor(context?: string);
    error(message: unknown, ...optional: unknown[]): void;
    log(message: unknown, ...optional: unknown[]): void;
  }
}

declare module '@nestjs/core' {
  export const NestFactory: {
    create(module: unknown, options?: { rawBody?: boolean; bodyParser?: boolean }): Promise<{ listen(port: number): Promise<unknown> }>;
  };
}

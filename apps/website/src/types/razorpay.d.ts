export {};

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open(): void;
      on(name: string, callback: (value: unknown) => void): void;
    };
  }
}

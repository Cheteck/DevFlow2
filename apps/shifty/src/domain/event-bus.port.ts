export type EventHandler = (payload: unknown) => void | Promise<void>;

export interface EventBusPort {
  subscribe(pattern: string, handler: EventHandler): void;
  publish(event: string, payload: unknown): void;
}
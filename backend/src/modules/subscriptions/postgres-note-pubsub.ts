import pg from "pg";
import { logger } from "../../observability/logger.js";
import type { DeletedNoteEvent, Note } from "../notes/notes.types.js";

/**
 * Cross-instance note realtime over PostgreSQL LISTEN/NOTIFY.
 *
 * Writers send only identifiers (NOTIFY payloads are capped at 8000 bytes). Each instance re-reads the
 * committed note before fanning it out, so note bodies never travel through the channel.
 * LISTEN needs a session-level connection: use a direct database URL, not a transaction-mode pooler.
 */
const CHANNEL = "synapse_note_events";
const MAX_QUEUED_EVENTS_PER_SUBSCRIBER = 500;
const RECONNECT_BASE_DELAY_MS = 1_000;
const RECONNECT_MAX_DELAY_MS = 30_000;

type NoteTopic = "NOTE_UPDATED" | "NOTE_DELETED";

type NoteEvent =
  | { topic: "NOTE_UPDATED"; payload: Note }
  | { topic: "NOTE_DELETED"; payload: DeletedNoteEvent };

type NoteEventMessage = {
  topic: NoteTopic;
  noteId: string;
  boardId: string;
};

export type PostgresNotePubSubOptions = {
  connectionString: string;
  /** Loads the committed note for a notification; returns null when the note no longer exists. */
  readNote: (noteId: string) => Promise<Note | null>;
  /** Used to emit NOTE_UPDATED and NOTE_DELETED notifications from this process. */
  notify: (channel: string, payload: string) => Promise<void>;
};

export class PostgresNotePubSub {
  private client: pg.Client | null = null;
  private readonly listeners = new Set<(event: NoteEvent) => void>();
  private processing: Promise<void> = Promise.resolve();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private stopped = false;

  constructor(private readonly options: PostgresNotePubSubOptions) {}

  async start(): Promise<void> {
    this.stopped = false;
    await this.connect();
  }

  async stop(): Promise<void> {
    this.stopped = true;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const client = this.client;
    this.client = null;
    await client?.end().catch(() => undefined);
  }

  publish(topic: "NOTE_UPDATED", payload: Note): Promise<void>;
  publish(topic: "NOTE_DELETED", payload: DeletedNoteEvent): Promise<void>;
  async publish(topic: NoteTopic, payload: Note | DeletedNoteEvent): Promise<void> {
    const message: NoteEventMessage = { topic, noteId: payload.id, boardId: payload.boardId };
    await this.options.notify(CHANNEL, JSON.stringify(message));
  }

  subscribe(topic: "NOTE_UPDATED"): AsyncIterable<Note>;
  subscribe(topic: "NOTE_DELETED"): AsyncIterable<DeletedNoteEvent>;
  subscribe(topic: NoteTopic): AsyncIterable<Note | DeletedNoteEvent> {
    return this.createIterable(topic);
  }

  private async connect(): Promise<void> {
    const client = new pg.Client({ connectionString: this.options.connectionString });

    client.on("notification", (message) => {
      if (message.channel === CHANNEL && message.payload) {
        this.enqueue(message.payload);
      }
    });
    client.on("error", (error: Error) => {
      logger.error("realtime.listener_failed", { error });
      this.scheduleReconnect();
    });
    client.on("end", () => {
      this.scheduleReconnect();
    });

    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
    } catch (error) {
      await client.end().catch(() => undefined);
      logger.error("realtime.listener_connect_failed", { error });
      this.scheduleReconnect();
      return;
    }

    this.client = client;
    this.reconnectAttempt = 0;
    logger.info("realtime.listener_started", { channel: CHANNEL });
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) {
      return;
    }

    this.client = null;
    const delayMs = Math.min(
      RECONNECT_BASE_DELAY_MS * 2 ** this.reconnectAttempt,
      RECONNECT_MAX_DELAY_MS
    );
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delayMs);
  }

  /** Events are handled one at a time so an older read can never be delivered after a newer one. */
  private enqueue(rawMessage: string): void {
    this.processing = this.processing.then(() => this.handle(rawMessage)).catch((error: unknown) => {
      logger.error("realtime.event_failed", { error });
    });
  }

  private async handle(rawMessage: string): Promise<void> {
    const message = JSON.parse(rawMessage) as NoteEventMessage;

    if (message.topic === "NOTE_DELETED") {
      this.emit({
        topic: "NOTE_DELETED",
        payload: { id: message.noteId, boardId: message.boardId },
      });
      return;
    }

    const note = await this.options.readNote(message.noteId);

    if (note) {
      this.emit({ topic: "NOTE_UPDATED", payload: note });
    }
  }

  private emit(event: NoteEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private createIterable<T extends Note | DeletedNoteEvent>(topic: NoteTopic): AsyncIterable<T> {
    const listeners = this.listeners;

    return {
      [Symbol.asyncIterator]: () => {
        const queue: T[] = [];
        let wakeUp: (() => void) | null = null;
        let closed = false;

        const listener = (event: NoteEvent): void => {
          if (event.topic !== topic || closed) {
            return;
          }

          if (queue.length >= MAX_QUEUED_EVENTS_PER_SUBSCRIBER) {
            queue.shift();
            logger.warn("realtime.subscriber_queue_overflow", { topic });
          }

          queue.push(event.payload as T);
          wakeUp?.();
          wakeUp = null;
        };

        listeners.add(listener);

        const close = (): void => {
          closed = true;
          listeners.delete(listener);
          wakeUp?.();
          wakeUp = null;
        };

        return {
          next: async (): Promise<IteratorResult<T>> => {
            while (queue.length === 0 && !closed) {
              await new Promise<void>((resolve) => {
                wakeUp = resolve;
              });
            }

            const value = queue.shift();

            if (value === undefined) {
              return { value: undefined, done: true };
            }

            return { value, done: false };
          },
          return: async (): Promise<IteratorResult<T>> => {
            close();
            return { value: undefined, done: true };
          },
        };
      },
    };
  }
}

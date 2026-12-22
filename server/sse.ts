import type { Response } from 'express';

interface SseClient {
  res: Response;
  uid: string;
  isAdmin: boolean;
  providerId?: string;
}

const clients = new Set<SseClient>();

export function addSseClient(client: SseClient): void {
  clients.add(client);
}

export function removeSseClient(res: Response): void {
  for (const client of clients) {
    if (client.res === res) clients.delete(client);
  }
}

export function sseClientCount(): number {
  return clients.size;
}

function send(client: SseClient, event: string, payload: Record<string, unknown>): void {
  try {
    client.res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  } catch {
    clients.delete(client);
  }
}

function broadcast(
  event: string,
  payload: Record<string, unknown>,
  canReceive: (client: SseClient) => boolean
): void {
  for (const client of clients) {
    if (canReceive(client)) send(client, event, payload);
  }
}

export function broadcastAdminEvent(event: string, payload: Record<string, unknown>): void {
  broadcast(event, payload, (client) => client.isAdmin);
}

export function broadcastProviderEvent(
  providerId: string,
  event: string,
  payload: Record<string, unknown>
): void {
  broadcast(event, payload, (client) => client.isAdmin || client.providerId === providerId);
}

export function closeAllSseClients(): void {
  for (const client of clients) {
    try {
      client.res.end();
    } catch {
      // ignore close errors
    }
  }
  clients.clear();
}

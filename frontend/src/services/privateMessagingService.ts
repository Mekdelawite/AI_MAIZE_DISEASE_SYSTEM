import { apiDownloadBlob, apiRequest } from './api';

export interface PrivateParticipant {
  id: number;
  name: string;
  role: 'farmer' | 'extension_agent';
}

export interface PrivateAttachment {
  name: string;
  mime_type: string;
  kind: 'image' | 'document' | 'audio' | 'video';
  size: number;
  url: string;
}

export interface PrivateMessage {
  id: number;
  conversation_id: number;
  sender_id: number;
  recipient_id: number;
  content: string | null;
  created_at: string;
  status: 'sent' | 'delivered' | 'read';
  delivered_at: string | null;
  read_at: string | null;
  attachment: PrivateAttachment | null;
  is_mine: boolean;
}

export interface PrivateConversationSummary {
  id: number;
  participant: PrivateParticipant;
  last_message: PrivateMessage | null;
  unread_count: number;
  updated_at: string | null;
}

const BASE = '/api/discussion/private';

export const privateMessagingService = {
  async getContacts(): Promise<PrivateParticipant[]> {
    const response = await apiRequest<{ contacts: PrivateParticipant[] }>(`${BASE}/contacts`);
    return response.contacts || [];
  },
  async getConversations(): Promise<PrivateConversationSummary[]> {
    const response = await apiRequest<{ conversations: PrivateConversationSummary[] }>(`${BASE}/conversations`);
    return response.conversations || [];
  },
  async createConversation(participantId: number): Promise<number> {
    const response = await apiRequest<{ id: number }>(`${BASE}/conversations`, {
      method: 'POST',
      body: { participant_id: participantId },
    });
    return response.id;
  },
  async getMessages(conversationId: number): Promise<PrivateMessage[]> {
    const response = await apiRequest<{ messages: PrivateMessage[] }>(`${BASE}/conversations/${conversationId}/messages`);
    return response.messages || [];
  },
  async sendMessage(conversationId: number, clientMessageId: string, content: string, attachment?: File): Promise<PrivateMessage> {
    const body = new FormData();
    body.append('client_message_id', clientMessageId);
    body.append('content', content);
    if (attachment) body.append('attachment', attachment);
    return apiRequest<PrivateMessage>(`${BASE}/conversations/${conversationId}/messages`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': clientMessageId },
    });
  },
  async markConversationRead(conversationId: number): Promise<void> {
    await apiRequest(`${BASE}/conversations/${conversationId}/read`, { method: 'POST' });
  },
  async getAttachment(url: string): Promise<Blob> {
    const { blob } = await apiDownloadBlob(url);
    return blob;
  },
};

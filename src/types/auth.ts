export type { CutlistFirebaseUser as AuthUser, AllowedUserRecord } from '../firebase';

export type ContactMessageStatus = 'open' | 'done';

export interface ContactAttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
}

export interface ContactAttachmentRecord extends ContactAttachmentMeta {
  dataUrl: string;
  createdAt?: string;
}

export interface ContactMessageRecord {
  id: string;
  name: string;
  email: string;
  message: string;
  status: ContactMessageStatus;
  attachmentCount: number;
  attachmentsMeta: ContactAttachmentMeta[];
  createdAt: string;
  updatedAt?: string;
  source?: string;
}

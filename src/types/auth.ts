export type { CutlistFirebaseUser as AuthUser, AllowedUserRecord } from '../firebase';

export interface ContactMessageRecord {
  id: string;
  name: string;
  email: string;
  message: string;
  createdAt: string;
  source?: string;
}

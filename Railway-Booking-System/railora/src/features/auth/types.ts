export interface AuthResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  message: string;
}

export interface LegacyAuthSession {
  accessToken?: string;
  refreshToken?: string;
  tokenType?: string;
  expiresIn?: number;
  message?: string;
}

export interface UserResponse {
  userId: number;
  username: string;
  fullName: string;
  email: string;
  phoneNumber: string | null;
  status: string;
  createdAt: string;
}

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface RegistrationDetails {
  username: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  password: string;
}

export type AuthErrorReason =
  | 'session-expired'
  | 'reuse-detected'
  | 'transient-error'
  | 'legacy-migration-failed';

export type AuthState =
  | { status: 'loading'; isSlowWakeUp?: boolean }
  | { status: 'unauthenticated'; notice?: string; reason?: AuthErrorReason }
  | { status: 'error'; message: string; canRetry: boolean; hasLegacySession?: boolean }
  | { status: 'authenticated'; user: UserResponse };

export interface RefreshMeta {
  generation: number;
  refreshedAtMs: number;
  loggedOut?: boolean;
}

export type AuthSyncMessage =
  | {
      type: 'TOKEN_REFRESHED';
      senderId: string;
      accessToken: string;
      tokenType: string;
      expiresIn: number;
      expiresAtMs: number;
      generation: number;
      refreshedAtMs: number;
    }
  | {
      type: 'LOGOUT';
      senderId: string;
      generation?: number;
      reason?: AuthErrorReason;
      notice?: string;
    }
  | {
      type: 'REFRESH_STARTED';
      senderId: string;
      expiresAtMs: number;
    }
  | {
      type: 'REFRESH_FINISHED';
      senderId: string;
    };

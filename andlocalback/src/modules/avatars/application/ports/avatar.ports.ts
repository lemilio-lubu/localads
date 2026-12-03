export interface AvatarRepository {
  findByUser(userId: string): Promise<Buffer | null>;
  save(userId: string, content: Buffer): Promise<void>;
  remove(userId: string): Promise<void>;
}

/** Deja la imagen cuadrada, pequeña y sin datos ocultos (ubicación, cámara). */
export interface AvatarImageProcessor {
  process(image: Buffer): Promise<Buffer>;
}

export const AVATAR_REPOSITORY = Symbol("AVATAR_REPOSITORY");
export const AVATAR_IMAGE_PROCESSOR = Symbol("AVATAR_IMAGE_PROCESSOR");

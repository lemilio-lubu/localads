import { IsNotEmpty, IsString, MaxLength } from "class-validator";

/* Las reglas de cada dato, con su mensaje, las aplica el dominio. */
export class RenameOwnProfileDto {
  @IsString() @MaxLength(120) name!: string;
}

export class ChangeOwnEmailDto {
  @IsString() @MaxLength(200) email!: string;
  @IsString() @IsNotEmpty() @MaxLength(200) password!: string;
}

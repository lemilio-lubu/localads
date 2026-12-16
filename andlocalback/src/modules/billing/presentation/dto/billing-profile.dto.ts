import { IsBoolean, IsOptional, IsString, MaxLength, ValidateIf } from "class-validator";

export class BillingProfileDto {
  @IsString({ message: "El RUC es obligatorio" }) @MaxLength(20, { message: "El RUC debe tener 13 dígitos" }) ruc!: string;
  @IsString({ message: "El nombre o razón social es obligatorio" }) @MaxLength(300, { message: "El nombre o razón social admite hasta 300 caracteres" }) name!: string;
  @IsString({ message: "El correo es obligatorio" }) @MaxLength(120, { message: "El correo admite hasta 120 caracteres" }) email!: string;
  @IsOptional() @IsString({ message: "La dirección debe ser texto" }) @MaxLength(300, { message: "La dirección admite hasta 300 caracteres" }) address?: string;
  @IsOptional() @IsString({ message: "El teléfono debe ser texto" }) @MaxLength(30, { message: "El teléfono es demasiado largo" }) phone?: string;
}

export class AddBillingProfileDto extends BillingProfileDto {
  @IsOptional() @IsBoolean({ message: "makeDefault debe ser verdadero o falso" }) makeDefault?: boolean;
}

export class SetDefaultBillingProfileDto {
  @ValidateIf((_, value) => value !== null) @IsString({ message: "Elige unos datos de tu libreta" }) @MaxLength(100) profileId!: string | null;
}

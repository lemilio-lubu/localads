import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEmail, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from "class-validator";
import { AccountType, AdvertisingPlatform } from "../../../recharges/domain/recharge.types";

/* Una sucursal es un cliente entero: los mismos campos que el alta de un
   cliente, sin gestor (lo pone la empresa) ni acceso (es el de la empresa). */
export class CompanyBranchDto {
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  /* Correo de facturación de la sucursal; puede repetir el de la empresa. */
  @IsEmail() email!: string;
  @IsString({ message: "El RUC es obligatorio" }) @MaxLength(20, { message: "El RUC debe tener 13 dígitos" }) ruc!: string;
  @IsEnum(AccountType) accountType!: AccountType;
  @IsArray() @IsEnum(AdvertisingPlatform, { each: true }) platforms!: AdvertisingPlatform[];
  @IsOptional() @IsInt() @Min(0) @Max(365) creditDays = 0;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) creditLimit = 0;
  @IsOptional() @IsString() @MaxLength(200) address?: string | null;
  @IsOptional() @IsString() @MaxLength(20) phone?: string | null;
}

export class CreateCompanyDto {
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  /* Razón social del RUC que comparten las sucursales: va en sus facturas. */
  @IsString() @MinLength(2) @MaxLength(300) legalName!: string;
  /* Con este correo entra la persona de la empresa a todas las sucursales. */
  @IsEmail() accessEmail!: string;
  /* El tope real lo da el caso de uso, con un mensaje que explica qué hacer. */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => CompanyBranchDto) branches!: CompanyBranchDto[];
  /* Solo lo aplica un admin, como en el alta de un cliente. */
  @IsOptional() @IsString() @MaxLength(60) managerId?: string;
}

export class AddBranchDto extends CompanyBranchDto {
  @IsOptional() @IsString() @MaxLength(60) managerId?: string;
}

export class ConvertToCompanyDto {
  @IsString() @MaxLength(60) clientId!: string;
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @IsString() @MinLength(2) @MaxLength(300) legalName!: string;
  /* Nombre que toma el cliente como sucursal; sin él conserva el suyo. */
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) branchName?: string;
}

export class UpdateCompanyDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(300) legalName?: string;
  @IsOptional() @IsEmail() accessEmail?: string;
}

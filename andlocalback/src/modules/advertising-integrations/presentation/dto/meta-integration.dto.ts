import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, MaxLength, ValidateNested } from "class-validator";

/* Los límites del lote duplican los del caso de uso a propósito: el DTO corta
   lo absurdo en la entrada y el caso de uso dice el motivo. */
export class ImportMetaAccountsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsString({ each: true }) @MaxLength(40, { each: true })
  ids!: string[];
}

export class MetaBindingDto {
  @IsString() @MaxLength(40) externalMetaAccountId!: string;
  @IsString() @MaxLength(60) clientId!: string;
  @IsString() @MaxLength(60) pautaId!: string;
}

export class BindMetaAccountsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => MetaBindingDto)
  bindings!: MetaBindingDto[];
}

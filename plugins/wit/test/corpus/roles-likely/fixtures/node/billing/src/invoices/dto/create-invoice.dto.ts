import { IsNumber, IsString } from "class-validator";

export class CreateInvoiceDto {
  @IsString() id!: string;
  @IsNumber() net!: number;
  @IsString() country!: string;
}

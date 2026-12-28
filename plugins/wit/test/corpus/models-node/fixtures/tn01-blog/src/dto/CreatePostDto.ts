import { IsBoolean, IsOptional, IsString, Length } from "class-validator";

export class CreatePostDto {
  @IsString()
  @Length(1, 120)
  title: string;

  @IsString()
  body: string;

  @IsOptional()
  @IsBoolean()
  published?: boolean;
}

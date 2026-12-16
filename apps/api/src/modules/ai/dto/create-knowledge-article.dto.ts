import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateKnowledgeArticleDto {
  @ApiProperty({ description: '知识库条目标题', maxLength: 200 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiProperty({ description: '知识库正文/售后政策', maxLength: 20000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(20000)
  content!: string;
}

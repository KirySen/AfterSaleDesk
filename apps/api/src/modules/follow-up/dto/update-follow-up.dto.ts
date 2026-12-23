import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { FollowUpStatus } from '@prisma/client';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateFollowUpDto {
  @ApiPropertyOptional({
    enum: [FollowUpStatus.COMPLETED, FollowUpStatus.CANCELLED],
  })
  @IsOptional()
  @IsEnum(FollowUpStatus)
  status?: FollowUpStatus;

  @ApiPropertyOptional({ description: '完成/取消结果说明', maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  result?: string;
}

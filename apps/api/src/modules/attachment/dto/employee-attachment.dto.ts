import { Transform } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class EmployeeAttachmentDto {
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @ApiPropertyOptional({
    description: '是否仅员工可见',
    default: false,
    type: Boolean,
  })
  @IsOptional()
  @IsBoolean()
  isInternal = false;
}

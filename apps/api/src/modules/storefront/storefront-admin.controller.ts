import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { memoryStorage } from 'multer';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/auth.types';
import { CreateAnnouncementDto, UpdateAnnouncementDto } from './dto/announcement.dto';
import {
  CreateProductCategoryDto,
  UpdateProductCategoryDto,
} from './dto/category.dto';
import {
  AdminListProductsDto,
  CreateProductDto,
  UpdateProductDto,
} from './dto/product.dto';
import { UpdateStorefrontSettingsDto } from './dto/update-storefront-settings.dto';
import { StorefrontService } from './storefront.service';
import { resolveStorefrontMediaDirectory } from './storefront-media-path';

@Controller('storefront-admin')
@ApiTags('Storefront Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class StorefrontAdminController {
  constructor(
    private readonly storefrontService: StorefrontService,
    private readonly config: ConfigService,
  ) {}

  @Get('settings')
  @ApiOperation({ summary: '读取品牌商城设置与线上交易合规状态' })
  @ApiOkResponse({ description: '商家看到完整的合规记录与交易开关状态' })
  getSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.storefrontService.getAdminSettings(user);
  }

  @Patch('settings')
  @ApiOperation({ summary: '更新品牌商城设置；开启线上交易必须提供合规结论与目标市场' })
  updateSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: UpdateStorefrontSettingsDto,
  ) {
    return this.storefrontService.updateSettings(user, input);
  }

  @Get('categories')
  listCategories(@CurrentUser() user: AuthenticatedUser) {
    return this.storefrontService.listAdminCategories(user);
  }

  @Post('categories')
  @ApiCreatedResponse({ description: '分类已创建' })
  createCategory(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateProductCategoryDto,
  ) {
    return this.storefrontService.createCategory(user, input);
  }

  @Patch('categories/:id')
  updateCategory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') categoryId: string,
    @Body() input: UpdateProductCategoryDto,
  ) {
    return this.storefrontService.updateCategory(user, categoryId, input);
  }

  @Delete('categories/:id')
  deleteCategory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') categoryId: string,
  ) {
    return this.storefrontService.deleteCategory(user, categoryId);
  }

  @Get('products')
  listProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: AdminListProductsDto,
  ) {
    return this.storefrontService.listAdminProducts(user, filters);
  }

  @Post('products/images')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: '上传商城商品图片（JPEG、PNG、WebP，最大 5 MB）' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
      fileFilter: (_request, file, callback) => {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
          callback(new BadRequestException('仅支持 JPEG、PNG 或 WebP 图片'), false);
          return;
        }
        callback(null, true);
      },
    }),
  )
  async uploadProductImage(
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file || file.size === 0) {
      throw new BadRequestException('请选择有效的图片文件');
    }

    const extensionByMime: Record<string, string> = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
    };
    const extension = extensionByMime[file.mimetype];
    const signatureMatches =
      (file.mimetype === 'image/jpeg' &&
        file.buffer.length >= 3 &&
        file.buffer[0] === 0xff &&
        file.buffer[1] === 0xd8 &&
        file.buffer[2] === 0xff) ||
      (file.mimetype === 'image/png' &&
        file.buffer.subarray(0, 8).equals(
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        )) ||
      (file.mimetype === 'image/webp' &&
        file.buffer.length >= 12 &&
        file.buffer.toString('ascii', 0, 4) === 'RIFF' &&
        file.buffer.toString('ascii', 8, 12) === 'WEBP');
    if (!extension || !signatureMatches) {
      throw new BadRequestException('图片内容与文件类型不匹配');
    }

    const digest = createHash('sha256').update(file.buffer).digest('hex');
    const filename = `${digest}${extension}`;
    const directory = resolveStorefrontMediaDirectory(
      this.config.get<string>('STOREFRONT_MEDIA_DIR'),
    );
    await mkdir(directory, { recursive: true });
    await writeFile(resolve(directory, filename), file.buffer, { flag: 'wx' }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      },
    );
    return {
      filename,
      url: `/api/v1/storefront-media/${filename}`,
      size: file.size,
      contentType: file.mimetype,
    };
  }

  @Post('products')
  @ApiCreatedResponse({ description: '商品已创建' })
  createProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateProductDto,
  ) {
    return this.storefrontService.createProduct(user, input);
  }

  @Patch('products/:id')
  updateProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') productId: string,
    @Body() input: UpdateProductDto,
  ) {
    return this.storefrontService.updateProduct(user, productId, input);
  }

  @Delete('products/:id')
  deleteProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') productId: string,
  ) {
    return this.storefrontService.deleteProduct(user, productId);
  }

  @Get('announcements')
  listAnnouncements(@CurrentUser() user: AuthenticatedUser) {
    return this.storefrontService.listAdminAnnouncements(user);
  }

  @Post('announcements')
  createAnnouncement(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateAnnouncementDto,
  ) {
    return this.storefrontService.createAnnouncement(user, input);
  }

  @Patch('announcements/:id')
  updateAnnouncement(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') announcementId: string,
    @Body() input: UpdateAnnouncementDto,
  ) {
    return this.storefrontService.updateAnnouncement(
      user,
      announcementId,
      input,
    );
  }

  @Delete('announcements/:id')
  deleteAnnouncement(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') announcementId: string,
  ) {
    return this.storefrontService.deleteAnnouncement(user, announcementId);
  }
}

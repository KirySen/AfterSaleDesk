import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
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

@Controller('storefront-admin')
@ApiTags('Storefront Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class StorefrontAdminController {
  constructor(private readonly storefrontService: StorefrontService) {}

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

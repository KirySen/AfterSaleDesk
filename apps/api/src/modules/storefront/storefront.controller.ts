import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ListStorefrontProductsDto } from './dto/product.dto';
import { StorefrontService } from './storefront.service';

@Controller('storefront/:tenantRef')
@ApiTags('Public Storefront')
export class StorefrontController {
  constructor(private readonly storefrontService: StorefrontService) {}

  @Get('home')
  @ApiOperation({
    summary: '获取公开品牌商城首页（公告、分类、主推商品与合规交易状态）',
  })
  @ApiOkResponse({ description: '仅返回已上架的公开内容与线上交易可用状态' })
  home(@Param('tenantRef') tenantRef: string) {
    return this.storefrontService.getHome(tenantRef);
  }

  @Get('categories')
  @ApiOperation({ summary: '获取已上架的商品分类' })
  categories(@Param('tenantRef') tenantRef: string) {
    return this.storefrontService.listCategories(tenantRef);
  }

  @Get('categories/:categorySlug/brands')
  @ApiOperation({ summary: '获取指定分类下可用的商品品牌筛选项' })
  categoryBrands(
    @Param('tenantRef') tenantRef: string,
    @Param('categorySlug') categorySlug: string,
  ) {
    return this.storefrontService.listCategoryBrands(tenantRef, categorySlug);
  }

  @Get('products')
  @ApiOperation({ summary: '分页查询已上架商品，支持分类与关键词筛选' })
  products(
    @Param('tenantRef') tenantRef: string,
    @Query() query: ListStorefrontProductsDto,
  ) {
    return this.storefrontService.listProducts(tenantRef, query);
  }

  @Get('products/:slugOrId')
  @ApiOperation({ summary: '获取公开商品详情与同分类推荐' })
  product(
    @Param('tenantRef') tenantRef: string,
    @Param('slugOrId') slugOrId: string,
  ) {
    return this.storefrontService.getProduct(tenantRef, slugOrId);
  }
}

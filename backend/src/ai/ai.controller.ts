import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { apiTags } from '../api-docs';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { BusinessUser } from '../auth/auth.types';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AlertIdDto, PatchRestockDto, RestockProductDto, RestockQueryDto, ReviewAlertDto } from './ai.dto';
import { AiService } from './ai.service';

@Controller('ai')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
@ApiBearerAuth()
@ApiTags(apiTags.ai)
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('alerts')
  @ApiOperation({ summary: 'Xem cảnh báo bất thường', description: 'Chỉ ADMIN. Cảnh báo không tự khóa tài khoản hay chặn giao dịch.' })
  @ApiOkResponse({ description: 'Cảnh báo chưa xem trước, sau đó mới nhất trước' })
  alerts() { return this.ai.alerts(); }

  @Patch('alerts/:id')
  @ApiOperation({ summary: 'Ghi kết quả xem xét một cảnh báo' })
  @ApiOkResponse({ description: 'Đã lưu' })
  @ApiResponse({ status: 503, description: 'Chưa chạy AI_MIGRATION.sql' })
  review(@Param() { id }: AlertIdDto, @Body() dto: ReviewAlertDto, @CurrentUser() actor: BusinessUser) { return this.ai.review(id, dto.status, actor); }

  @Get('restock')
  @ApiOperation({ summary: 'Xem gợi ý nhập hàng', description: 'Dự báo lượng xuất theo tuần của từng sản phẩm đang hoạt động và số lượng nên nhập.' })
  @ApiOkResponse({ description: 'Sản phẩm sắp hết trước' })
  restock(@Query() query: RestockQueryDto) { return this.ai.restock(query.exclude_suspects); }

  @Patch('restock/:productId')
  @ApiOperation({ summary: 'Đổi thời gian chờ hàng, áp dụng đề xuất của AI hoặc duyệt gợi ý', description: 'Không thay đổi tồn kho.' })
  @ApiOkResponse({ description: 'Gợi ý sau khi cập nhật' })
  update(@Param() { productId }: RestockProductDto, @Query() query: RestockQueryDto, @Body() dto: PatchRestockDto, @CurrentUser() actor: BusinessUser) {
    return this.ai.updateRestock(productId, dto, query.exclude_suspects, actor);
  }

  @Post('insight')
  @HttpCode(200)
  @ApiOperation({ summary: 'Nhờ AI bên ngoài phân tích tình huống', description: 'Chỉ gửi tên sản phẩm và số liệu tổng hợp theo tuần. Cần AI_API_KEY.' })
  @ApiOkResponse({ description: 'Đã lưu phân tích mới' })
  @ApiResponse({ status: 503, description: 'Chưa có key, hết lượt hoặc AI bên ngoài lỗi' })
  insight() { return this.ai.refreshInsight(); }
}

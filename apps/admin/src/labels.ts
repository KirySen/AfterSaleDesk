export const orderStatusLabels: Record<string, string> = {
  PENDING_CONFIRMATION: '待客服确认',
  PENDING_PAYMENT: '待付款',
  PAID: '已付款',
  SHIPPED: '已发货',
  FULFILLED: '已履约',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REFUNDED: '已退款',
};

export const afterSaleTypeLabels: Record<string, string> = {
  RETURN: '退货',
  REFUND: '退款',
  EXCHANGE: '换货',
  RESEND: '补发',
  OTHER: '其他',
};

export const afterSaleStatusLabels: Record<string, string> = {
  PENDING_REVIEW: '待审核',
  PROCESSING: '处理中',
  WAITING_EXTERNAL: '等待外部处理',
  COMPLETED: '已完成',
  REJECTED: '已拒绝',
};

export const afterSaleStatusSeverity: Record<string, string> = {
  PENDING_REVIEW: 'warning',
  PROCESSING: 'primary',
  WAITING_EXTERNAL: 'info',
  COMPLETED: 'success',
  REJECTED: 'danger',
};

export const followUpStatusLabels: Record<string, string> = {
  PENDING: '待处理',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
};

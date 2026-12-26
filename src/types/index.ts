export type DishCategory = '大荤' | '小荤' | '素' | '汤';

export interface DishRecipe {
  /** 预计耗时，如 "25 分钟" */
  prepTime?: string;
  /** 难度，如 "家常快手" / "进阶硬菜" */
  difficulty?: string;
  /** 主料与常用调味清单 */
  ingredients: string[];
  /** 分步做法 */
  steps: string[];
  /** 大厨小贴士 */
  tip?: string;
}

export interface Dish {
  id: string;
  name: string;
  category: DishCategory;
  cover: string;
  desc: string;
  tags: string[];
  spicy?: 0 | 1 | 2;
  /** 是否用户后厨自定义新增菜 */
  isCustom?: boolean;
  /** 私房做法（内置菜默认读取 recipes.ts，可由大厨自定义修改） */
  recipe?: DishRecipe;
}

export interface CartItem {
  dishId: string;
  qty: number;
}

export type OrderStatus = 'pending' | 'accepted' | 'cooking' | 'ready' | 'done' | 'cancelled';

export interface OrderReviewPhoto {
  /** 存放在私有订单仓中的高清图路径（供 Hermes 微信桥接推送原图） */
  repoPath?: string;
  /** 轻量压缩预览图 DataURL（App 内离线直接展示） */
  dataUrl: string;
}

export interface OrderReview {
  rating: 1 | 2 | 3 | 4 | 5;
  comment: string;
  reviewerName: string;
  createdAt: number;
  photos: OrderReviewPhoto[];
}

export interface OrderDishSnapshot {
  dishId: string;
  name: string;
  category: DishCategory;
  cover: string;
  qty: number;
}

export interface KitchenOrder {
  id: string;
  createdAt: number;
  dinerName: string;
  mealTime: string;
  /** 用餐时间对应的本地时间戳（用于超 3 小时自动标记完成） */
  mealTimestamp?: number;
  items: OrderDishSnapshot[];
  flavorTags: string[];
  note: string;
  status: OrderStatus;
  updatedAt: number;
  /** 订单完成时间戳（评价后自动写入） */
  completedAt?: number;
  /** 订单评价（星级、文字评论、实拍图片） */
  review?: OrderReview;
  /** 标记本机 Hermes 微信桥接是否已转发评价通知 */
  hermesReviewNotifiedAt?: number;
  /** 标记本机 Hermes 微信桥接是否已转发通知 */
  hermesNotifiedAt?: number;
  /** 取消时间戳 */
  cancelledAt?: number;
  /** 标记本机 Hermes 微信桥接是否已转发取消通知 */
  hermesCancelNotifiedAt?: number;
  /** 最近编辑时间与编辑人 */
  editedAt?: number;
  editedBy?: string;
  /** 标记本机 Hermes 微信桥接已转发的编辑时间戳 */
  hermesEditNotifiedAt?: number;
}

export interface CloudSyncConfig {
  repo: string;
  token: string;
}

export interface KitchenAuthConfig {
  authRepo: string;
  token: string;
  updatedAt: number;
}

export interface KitchenAuthSession {
  username: string;
  usernameKey: string;
  authRepo: string;
  loggedInAt: number;
}

export interface KitchenCloudState {
  version: number;
  updatedAt: number;
  /** 清空历史订单水位线：早于该时间戳的本地缓存旧订单会被自动清除，避免多设备复活 */
  clearedBefore?: number;
  orders: KitchenOrder[];
  soldOutIds: string[];
  customDishes: Dish[];
  /** 大厨对任意菜品自定义的私房做法（按菜品 ID 索引，多端云同步） */
  customRecipes?: Record<string, DishRecipe>;
}

export interface AppPreferences {
  role: 'diner' | 'chef';
  dinerName: string;
}

export interface PushResult {
  channel: string;
  ok: boolean;
  detail: string;
}

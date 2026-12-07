export type DishCategory = '大荤' | '小荤' | '素' | '汤';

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
}

export interface CartItem {
  dishId: string;
  qty: number;
}

export type OrderStatus = 'pending' | 'accepted' | 'cooking' | 'ready' | 'cancelled';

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
  items: OrderDishSnapshot[];
  flavorTags: string[];
  note: string;
  status: OrderStatus;
  updatedAt: number;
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

export type WechatPushProvider = 'none' | 'pushplus' | 'wxpusher' | 'serverchan';

export interface WechatPushConfig {
  provider: WechatPushProvider;
  /** PushPlus token / Server酱 SendKey / WxPusher appToken */
  token: string;
  /** WxPusher 专用接收 UID（UID_xxxx） */
  wxpusherUid?: string;
}

export interface CloudSyncConfig {
  repo: string;
  token: string;
}

export interface KitchenCloudState {
  version: number;
  updatedAt: number;
  orders: KitchenOrder[];
  soldOutIds: string[];
  customDishes: Dish[];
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

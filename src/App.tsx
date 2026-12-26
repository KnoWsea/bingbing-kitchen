import React, { useState } from 'react';
import { BottomNav, type KitchenTab } from './components/BottomNav';
import { HarmonyInstallTip } from './components/HarmonyInstallTip';
import { KitchenUpdateBanner } from './components/KitchenUpdateBanner';
import { AuthGatePage } from './pages/AuthGatePage';
import { KitchenManagePage } from './pages/KitchenManagePage';
import { MenuPage } from './pages/MenuPage';
import { OrdersPage } from './pages/OrdersPage';
import { SettingsPage } from './pages/SettingsPage';
import { KitchenProvider, useKitchen } from './store/useKitchenStore';

const MainShell: React.FC = () => {
  const { toastMessage, availableUpdate, authConfig, authSession } = useKitchen();
  const [activeTab, setActiveTab] = useState<KitchenTab>('menu');

  // 强制门禁：必须先通过家庭 Token 校验并登录账号才能访问菜单、菜谱与订单，无任何访客入口
  if (!authConfig || !authSession) {
    return (
      <div className="min-h-screen bg-kitchen-paper relative">
        <KitchenUpdateBanner />
        {toastMessage && (
          <div className="fixed inset-x-0 bottom-10 z-50 flex justify-center px-4 pointer-events-none">
            <div className="rounded-2xl bg-[#3D261C]/92 px-4 py-2.5 text-xs font-bold text-[#FFF9F1] shadow-lg backdrop-blur-xs max-w-sm text-center">
              {toastMessage}
            </div>
          </div>
        )}
        <AuthGatePage />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-kitchen-paper safe-top relative">
      <KitchenUpdateBanner />
      <HarmonyInstallTip />

      {toastMessage && (
        <div className="fixed inset-x-0 bottom-40 md:bottom-24 z-50 flex justify-center px-4 pointer-events-none">
          <div className="rounded-2xl bg-[#3D261C]/92 px-4 py-2.5 text-xs font-bold text-[#FFF9F1] shadow-lg backdrop-blur-xs max-w-sm text-center">
            {toastMessage}
          </div>
        </div>
      )}

      <main className="md:pl-56 lg:pl-64">
        {activeTab === 'menu' && (
          <MenuPage
            onGoOrders={() => setActiveTab('orders')}
            onGoSettings={() => setActiveTab('settings')}
          />
        )}
        {activeTab === 'orders' && (
          <OrdersPage
            onGoMenu={() => setActiveTab('menu')}
            onGoSettings={() => setActiveTab('settings')}
          />
        )}
        {activeTab === 'kitchen' && <KitchenManagePage />}
        {activeTab === 'settings' && <SettingsPage />}
      </main>

      <BottomNav
        activeTab={activeTab}
        onChange={setActiveTab}
        pendingCount={0}
        hasUpdateDot={Boolean(availableUpdate)}
      />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <KitchenProvider>
      <MainShell />
    </KitchenProvider>
  );
};

export default App;

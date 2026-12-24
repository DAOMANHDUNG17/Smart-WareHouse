import type { ThemeConfig } from 'antd';

// SMART WAREHOUSE — RED ENTERPRISE DESIGN SYSTEM
// The only place colours are declared. styles.css reads them as --sw-* variables.
export const colors = {
  primary: '#B42332', primaryHover: '#C93544', primaryActive: '#8F1724',
  sidebar: '#831C28', sidebarDark: '#661520',
  tint: '#FBECEE', tintSoft: '#FDF6F7', background: '#F6F4F5', surface: '#FFFFFF',
  heading: '#231C1E', text: '#40383B', secondary: '#6E6468', border: '#EAE4E6', control: '#DCD4D7',
  // Danger is orange-red on purpose, so a delete button never looks like a primary one.
  success: '#16866C', warning: '#D99A20', error: '#C2410C',
};
export const fontFamily = '"Be Vietnam Pro", Inter, Arial, sans-serif';
export function applyDesignVariables() {
  for (const [name, value] of Object.entries(colors)) {
    document.documentElement.style.setProperty(`--sw-${name}`, value);
  }
}
export const warehouseTheme: ThemeConfig = {
  token: {
    colorPrimary: colors.primary, colorPrimaryHover: colors.primaryHover,
    colorPrimaryActive: colors.primaryActive, colorInfo: '#3F5FA8', colorLink: colors.primary,
    colorSuccess: colors.success, colorWarning: colors.warning, colorError: colors.error,
    // Soft fills for tags, alerts and tinted buttons; antd derives muddy ones from these hues.
    colorPrimaryBg: colors.tint, colorPrimaryBgHover: '#F7DDE1',
    colorSuccessBg: '#E6F5F0', colorSuccessBorder: '#B5DFD2',
    colorWarningBg: '#FFF4DC', colorWarningBorder: '#F3DDA9',
    colorInfoBg: '#EFF3FB', colorInfoBorder: '#CBD7EE',
    colorErrorBg: '#FFF1E8', colorErrorBgHover: '#FFE4D3', colorErrorBorder: '#F6CDB4',
    colorText: colors.text, colorTextHeading: colors.heading, colorTextSecondary: colors.secondary,
    colorBorder: colors.control, colorBorderSecondary: colors.border,
    colorBgLayout: colors.background, colorBgContainer: colors.surface,
    fontFamily, fontSize: 14, borderRadius: 10, borderRadiusLG: 14, borderRadiusSM: 8,
    controlHeight: 40, controlHeightLG: 46, controlHeightSM: 32,
    boxShadowSecondary: '0 12px 40px rgba(60, 20, 30, 0.12)',
  },
  components: {
    Layout: { bodyBg: colors.background, headerBg: colors.surface, siderBg: colors.surface },
    Card: { paddingLG: 24, headerFontSize: 16 },
    Button: {
      fontWeight: 600, paddingInline: 18, paddingInlineSM: 12, contentFontSizeSM: 13,
      primaryShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 1px 2px rgba(143, 23, 36, 0.32), 0 6px 14px -6px rgba(180, 35, 50, 0.6)',
      defaultShadow: '0 1px 2px rgba(60, 20, 30, 0.06)',
      dangerShadow: '0 1px 2px rgba(60, 20, 30, 0.06)',
      defaultHoverBg: colors.tintSoft, defaultActiveBg: colors.tint,
    },
    Input: { paddingInline: 12, activeShadow: '0 0 0 3px rgba(180, 35, 50, 0.1)' },
    Table: { headerBg: '#FAF7F8', headerColor: colors.secondary, headerSplitColor: 'transparent',
      rowHoverBg: colors.tintSoft, borderColor: '#F1ECEE', cellPaddingBlockMD: 13, cellPaddingInlineMD: 16 },
    Menu: { itemBg: 'transparent', itemColor: colors.text,
      itemHoverBg: colors.tintSoft, itemHoverColor: colors.primary, itemActiveBg: colors.tint,
      itemSelectedBg: colors.tint, itemSelectedColor: colors.primary, groupTitleColor: colors.secondary,
      activeBarWidth: 0, itemBorderRadius: 12, itemHeight: 46, iconSize: 16, collapsedIconSize: 16 },
    Tag: { borderRadiusSM: 7 },
    Modal: { titleFontSize: 18 },
    Drawer: { footerPaddingBlock: 20, footerPaddingInline: 24 },
    Descriptions: { labelBg: '#FAF7F8', itemPaddingBottom: 16 },
    Tabs: { titleFontSize: 15, horizontalItemGutter: 28 },
    Segmented: { trackBg: '#F1ECEE', itemSelectedColor: colors.primary },
  },
};

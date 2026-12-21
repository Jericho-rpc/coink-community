import { ChartNoAxesCombined, BookOpen, Wallet, Bell, Cable } from 'lucide-react';
export const groups = [
  { icon: ChartNoAxesCombined, label: ['行情', 'Markets'], pages: [['workspace', '专业看盘', 'Pro terminal']] },
  {
    icon: BookOpen,
    label: ['研究', 'Research'],
    pages: [
      ['history', '分析记录', 'Analysis'],
      ['reports', '研究报告', 'Reports'],
      ['news', '市场资讯', 'News'],
      ['memory', '个人记忆', 'Memory'],
    ],
  },
  {
    icon: Wallet,
    label: ['交易', 'Trading'],
    pages: [
      ['account', '持仓台账', 'Positions'],
      ['plans', '交易计划', 'Plans'],
      ['strategies', '策略实验室', 'Strategies'],
      ['journal', '交易复盘', 'Journal'],
    ],
  },
  {
    icon: Bell,
    label: ['消息', 'Messages'],
    pages: [
      ['inbox', '消息中心', 'Inbox'],
      ['automations', '定时提醒', 'Reminders'],
    ],
  },
  { icon: Cable, label: ['工具', 'Tools'], pages: [['developer', 'API 与智能体', 'API & agents']] },
];

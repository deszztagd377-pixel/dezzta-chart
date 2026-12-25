import React from 'react';
import { Activity, LineChart, Radio, Settings, Star, type LucideIcon } from 'lucide-react';
import './BottomNav.css';

export type NavItem = 'watchlist' | 'chart' | 'pair-detail' | 'markets' | 'scanner' | 'settings';
interface BottomNavProps { activeItem: NavItem; onSelect: (item: NavItem) => void; }
const navItems: Array<{ id: NavItem; label: string; accessibleLabel: string; icon: LucideIcon }> = [
  { id: 'watchlist', label: 'Watchlist', accessibleLabel: 'Watchlist', icon: Star },
  { id: 'chart', label: 'Chart', accessibleLabel: 'Chart', icon: LineChart },
  { id: 'markets', label: 'Markets', accessibleLabel: 'Markets', icon: Radio },
  { id: 'scanner', label: 'Scanner', accessibleLabel: 'Scanner', icon: Activity },
  { id: 'settings', label: 'Settings', accessibleLabel: 'Settings', icon: Settings },
];
const BottomNav: React.FC<BottomNavProps> = ({ activeItem, onSelect }) => (
  <nav className="bottom-nav" aria-label="Main navigation">
    {navItems.map(item => {
      const Icon = item.icon;
      const isActive = activeItem === item.id || (activeItem === 'pair-detail' && item.id === 'chart');
      return <button type="button" key={item.id} className={`nav-item ${isActive ? 'active' : ''}`}
        onClick={() => onSelect(item.id)} aria-label={item.accessibleLabel} aria-current={isActive ? 'page' : undefined}>
        <Icon size={19} strokeWidth={isActive ? 2.4 : 1.9} /><span className="nav-label">{item.label}</span>
      </button>;
    })}
  </nav>
);
export default BottomNav;

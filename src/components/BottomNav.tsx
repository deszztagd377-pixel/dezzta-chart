import React from 'react';
import { Activity, BarChart3, LineChart, RadioTower, Settings } from 'lucide-react';
import './BottomNav.css';

export type NavItem = 'watchlist' | 'chart' | 'markets' | 'scanner' | 'settings';

interface BottomNavProps {
  activeItem: NavItem;
  onSelect: (item: NavItem) => void;
}

const BottomNav: React.FC<BottomNavProps> = ({ activeItem, onSelect }) => {
  const navItems = [
    { id: 'watchlist' as NavItem, label: 'Watchlist', icon: BarChart3 },
    { id: 'chart' as NavItem, label: 'Chart', icon: LineChart },
    { id: 'markets' as NavItem, label: 'Markets', icon: RadioTower },
    { id: 'scanner' as NavItem, label: 'Scanner', icon: Activity },
    { id: 'settings' as NavItem, label: 'Settings', icon: Settings },
  ];

  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = activeItem === item.id;
        return (
          <button
            type="button"
            key={item.id}
            className={`nav-item ${isActive ? 'active' : ''}`}
            onClick={() => onSelect(item.id)}
            aria-label={item.label}
            aria-current={isActive ? 'page' : undefined}
          >
            <Icon size={19} strokeWidth={isActive ? 2.4 : 1.9} />
            <span className="nav-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};

export default BottomNav;

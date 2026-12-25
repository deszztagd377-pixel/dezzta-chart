import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import BottomNav, { type NavItem } from './BottomNav';
const labels: Record<NavItem,string> = { watchlist:'Watchlist', chart:'Chart', 'pair-detail':'Market Detail in This Pair', markets:'Markets', scanner:'Scanner', settings:'Settings' };
describe('BottomNav',()=>{
 it('renders six destinations including current-pair detail',()=>{
  const markup=renderToStaticMarkup(<BottomNav activeItem="chart" onSelect={vi.fn()}/>);
  expect(markup).toContain('aria-label="Main navigation"');
  for(const label of Object.values(labels)) expect(markup).toContain(label);
  expect((markup.match(/<button\b/g)??[])).toHaveLength(6);
 });
 it.each<NavItem>(['watchlist','chart','pair-detail','markets','scanner','settings'])('marks only active %s as current',(activeItem)=>{
  const markup=renderToStaticMarkup(<BottomNav activeItem={activeItem} onSelect={vi.fn()}/>);
  expect((markup.match(/aria-current="page"/g)??[])).toHaveLength(1);
  expect(markup).toContain('aria-label="'+labels[activeItem]+'" aria-current="page"');
 });
});

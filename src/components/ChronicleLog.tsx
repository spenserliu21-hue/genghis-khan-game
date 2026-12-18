import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ScrollText } from 'lucide-react';
import { SEASON_LABELS } from '../data/cultures';
import type { LogEntry } from '../types/game';

interface ChronicleLogProps {
  logs: LogEntry[];
}

export const ChronicleLog: React.FC<ChronicleLogProps> = ({ logs }) => {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="chronicle-box">
      <div className="chronicle-header" onClick={() => setCollapsed((v) => !v)}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <ScrollText size={14} />
          歐亞編年史（{logs.length}）
        </span>
        {collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </div>

      {!collapsed && (
        <div className="chronicle-list">
          {logs.map((entry) => (
            <div key={entry.id} className={`chronicle-item type-${entry.type}`}>
              <span style={{ color: '#bba98b', marginRight: 6 }}>
                [{entry.year}
                {SEASON_LABELS[entry.season]}]
              </span>
              {entry.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

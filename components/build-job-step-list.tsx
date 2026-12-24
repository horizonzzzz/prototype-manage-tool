'use client';

import React from 'react';

import type { BuildJobStepItem, BuildJobStepKey } from '@/lib/types';
import { cn } from '@/lib/utils';

type BuildJobStepListProps = {
  interactive?: boolean;
  steps: BuildJobStepItem[];
  selectedStepKey: BuildJobStepKey | null;
  onSelect: (stepKey: BuildJobStepKey) => void;
};

function getStatusClasses(status: string, selected: boolean) {
  if (status === 'success') {
    return {
      shell: cn(selected ? 'opacity-100 ring-1 ring-success-border' : 'opacity-90', 'border-success-border bg-success-muted'),
      dot: 'border-success bg-success',
      title: 'text-foreground',
    };
  }

  if (status === 'running') {
    return {
      shell: cn(selected ? 'opacity-100 ring-2 ring-info-border' : 'opacity-100', 'border-info-border bg-info-muted'),
      dot: 'border-info bg-info',
      title: 'text-info',
    };
  }

  if (status === 'failed') {
    return {
      shell: cn(selected ? 'opacity-100 ring-1 ring-destructive-border' : 'opacity-90', 'border-destructive-border bg-destructive-muted'),
      dot: 'border-destructive bg-destructive',
      title: 'text-destructive',
    };
  }

  return {
    shell: cn(selected ? 'opacity-100 border-border bg-muted/60' : 'opacity-70 border-transparent bg-transparent'),
    dot: 'border-border bg-transparent',
    title: selected ? 'text-foreground' : 'text-muted-foreground',
  };
}

export function BuildJobStepList({ steps, selectedStepKey, onSelect, interactive = true }: BuildJobStepListProps) {
  return (
    <div className="flex flex-col gap-2">
      {steps.map((step) => {
        const classes = getStatusClasses(step.status, step.key === selectedStepKey);

        return (
          <button
            key={step.key}
            type="button"
            disabled={!interactive}
            data-status={step.status}
            aria-pressed={step.key === selectedStepKey}
            aria-disabled={!interactive}
            className={cn(
              'flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors',
              interactive ? 'hover:bg-accent/60' : 'cursor-default',
              classes.shell,
            )}
            onClick={() => onSelect(step.key)}
          >
            <div className={cn('size-2.5 shrink-0 rounded-full border-2', classes.dot)} />
            <div className="min-w-0">
              <p className={cn('m-0 text-sm font-medium', classes.title)}>{step.label}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

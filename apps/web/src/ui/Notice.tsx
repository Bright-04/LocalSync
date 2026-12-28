import type { ReactNode } from 'react';
import { Container } from './Container.tsx';

export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Container title={title} className="mx-auto max-w-2xl">
      <div className="text-sm text-muted-foreground">{children}</div>
    </Container>
  );
}

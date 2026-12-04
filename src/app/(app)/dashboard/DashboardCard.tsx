import type { ReactNode } from "react";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading } from "@astryxdesign/core/Text";

export default function DashboardCard({ title, titleIcon, subtitle, children, footer }: {
  title: string;
  titleIcon?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Card padding={6} width="100%" height="100%" className="min-h-64">
      <VStack as="article" aria-label={title} gap={3} height="100%" className="min-w-0">
        <VStack as="header" gap={0}>
          <HStack gap={2} vAlign="center">
            {titleIcon}
            <Heading
              level={5}
              accessibilityLevel={2}
              className="[--text-heading-5-size:calc(var(--font-size-sm)_+_var(--spacing-0-5))]"
            >
              {title}
            </Heading>
          </HStack>
          {subtitle}
        </VStack>
        <VStack gap={3} className="min-w-0">{children}</VStack>
        {footer && <HStack as="footer" gap={2} wrap="wrap" vAlign="center" className="mt-auto">{footer}</HStack>}
      </VStack>
    </Card>
  );
}

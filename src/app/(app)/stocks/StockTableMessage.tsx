import type { ReactNode } from "react";
import { VStack } from "@astryxdesign/core/Layout";
import { Table, TableBody, TableCell, TableRow } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";

export default function StockTableMessage({ children, action, error = false }: {
  children: ReactNode;
  action?: ReactNode;
  error?: boolean;
}) {
  return (
    <VStack className="tbl">
      <Table>
        <TableBody>
          <TableRow>
            <TableCell className="empty-cell">
              <VStack gap={2} hAlign="center">
                <Text as="p" role={error ? "alert" : undefined}>{children}</Text>
                {action}
              </VStack>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </VStack>
  );
}

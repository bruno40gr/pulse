import type { TablePreferenceSchema } from './table-preferences'

export const REPORTING_INCOME_TX_TABLE_SCHEMA: TablePreferenceSchema = {
  storagePrefix: 'odeon:reporting-income-tx-table:v1',
  columnIds: [
    'account',
    'postedDate',
    'fundedDate',
    'method',
    'amount',
    'depositStatus',
    'processingFee',
    'offering',
    'invoice',
    'sourceId',
  ],
  defaultColumns: [
    'account',
    'postedDate',
    'fundedDate',
    'method',
    'amount',
    'depositStatus',
  ],
  requiredColumns: ['account'],
  sortKeys: ['postedDate', 'fundedDate', 'amount', 'holderName'],
  defaultSort: { key: 'postedDate', direction: 'desc' },
  pageSizes: [25, 50, 100, 250],
  defaultPageSize: 50,
}

export const REPORTING_INCOME_GROUP_TABLE_SCHEMA: TablePreferenceSchema = {
  storagePrefix: 'odeon:reporting-income-group-table:v1',
  columnIds: [
    'label',
    'grossReceipts',
    'refunds',
    'netCollected',
    'change',
    'share',
    'transactionCount',
  ],
  defaultColumns: [
    'label',
    'grossReceipts',
    'refunds',
    'netCollected',
    'change',
    'share',
  ],
  requiredColumns: ['label'],
  sortKeys: ['netCollected', 'grossReceipts', 'change', 'label'],
  defaultSort: { key: 'netCollected', direction: 'desc' },
  pageSizes: [25, 50, 100, 250],
  defaultPageSize: 50,
}

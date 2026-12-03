export const MAINTENANCE_VISIT_COLUMNS = 'id,company_id,visit_date,last_visit_date,next_visit_date,frequency,details,planned'
export const MAINTENANCE_VISIT_PLANNING_COLUMNS = `${MAINTENANCE_VISIT_COLUMNS},planned_for`
export const MAINTENANCE_BOOKING_UNAVAILABLE = 'Planned dates cannot be saved until the maintenance database update is applied.'
export const CUSTOMER_LOOKAHEAD_DAYS = 30

export const MAINTENANCE_FREQUENCIES = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
} as const

export type MaintenanceFrequency = keyof typeof MAINTENANCE_FREQUENCIES

export type MaintenanceVisit = {
  id: string
  company_id: string
  visit_date: string | null
  last_visit_date: string | null
  next_visit_date: string
  frequency: MaintenanceFrequency | null
  details: string | null
  planned: boolean
  planned_for?: string | null
}

export type UpcomingMaintenanceVisit = MaintenanceVisit & {
  companies: { company_name: string }
}

export function sameMaintenanceCycle(first: MaintenanceVisit, second: MaintenanceVisit) {
  return first.id === second.id && first.next_visit_date === second.next_visit_date
    && first.last_visit_date === second.last_visit_date && first.frequency === second.frequency
}

export function isMaintenanceSchemaMissing(code: string) {
  return ['PGRST200', 'PGRST205', '42P01', '42703'].includes(code)
}

export function isMaintenancePlanningColumnMissing(error: { code: string; message: string } | null) {
  return error && ['42703', 'PGRST204'].includes(error.code) && error.message.includes('planned_for')
}

export function maintenanceStatusLabel(planned: boolean) {
  return planned ? 'Planned' : 'Action needed to plan'
}

export function customerLookaheadEnd(today: string) {
  const end = new Date(`${today}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() + CUSTOMER_LOOKAHEAD_DAYS)
  return end.toISOString().slice(0, 10)
}

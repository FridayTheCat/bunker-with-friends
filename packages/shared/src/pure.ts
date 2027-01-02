// Чистая точка входа без контента паков.
// Не импортирует (прямо или косвенно) ./content — контентные JSON не попадают в клиентский бандл.
export * from './types'
export * from './protocol'
export * from './packs/schema'
export * from './packs/validate'
export * from './rules'
export * from './professions'
export * from './prompts'
export * from './skills'
export * from './effects'
export * from './descriptions'

export const BASE_PACK_ID = 'base'

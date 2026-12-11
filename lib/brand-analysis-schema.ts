import { eventThemes } from './content-studio'
import { flyerDirectionOptions, flyerTypeControls } from './flyer-direction'
import { maxDesignTemplateNameLength, maxTemplateSuggestedUsesLength } from './flyer-templates'

function objectSchema(properties: Record<string, unknown>) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false }
}

const layout = objectSchema({
  name: { type: 'string', minLength: 1, maxLength: maxDesignTemplateNameLength },
  designId: { type: 'string', enum: eventThemes.map(theme => theme.id) },
  direction: objectSchema(Object.fromEntries(Object.entries(flyerDirectionOptions).map(([key, values]) =>
    [key, { type: 'string', enum: values }]))),
  imageLayout: { type: 'string', enum: ['separate', 'overlay'] },
  accent: { type: 'string', enum: ['primaryColor', 'secondaryColor', 'accentColor'] },
  typography: objectSchema(Object.fromEntries(Object.entries(flyerTypeControls).map(([key, { min, max }]) =>
    [key, { type: 'integer', minimum: min, maximum: max }]))),
})

/** Match the existing response validator; business rules still run after decoding. */
export function brandAnalysisSchema(fields: string[], mode?: 'options' | 'template' | 'refine') {
  const properties: Record<string, unknown> = Object.fromEntries(fields.map(field => [field, {
    type: 'string', minLength: 1, maxLength: field === 'suggestedUses' ? maxTemplateSuggestedUsesLength : 4000,
  }]))
  if (mode === 'options' || mode === 'template') {
    const count = mode === 'options' ? 4 : 1
    properties.layouts = { type: 'array', items: layout, minItems: count, maxItems: count }
  } else if (mode === 'refine') properties.layout = layout
  return { name: 'brand_analysis', strict: true, schema: objectSchema(properties) }
}
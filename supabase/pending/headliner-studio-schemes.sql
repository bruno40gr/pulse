-- Review only. Headliner design system 8826ef3. Keep every existing palette and its relative order.
-- Back out by removing just these two schemes in the Brand Portal.
DO $schemes$
DECLARE
  additions constant jsonb := $colors$[
  {
    "name": "Studio Sessions",
    "program": "Studio Sessions",
    "colors": [
      "#E8DDFF",
      "#7651A8",
      "#1A130F",
      "#FF0044"
    ],
    "roles": [
      {
        "key": "dominant",
        "color": "#E8DDFF",
        "pct": 50,
        "application": "Main background and panels"
      },
      {
        "key": "secondary",
        "color": "#7651A8",
        "pct": 25,
        "application": "Feature panels and decorative shapes"
      },
      {
        "key": "accent",
        "color": "#1A130F",
        "pct": 15,
        "application": "Headlines and body text on lavender"
      },
      {
        "key": "accent2",
        "color": "#FF0044",
        "pct": 10,
        "application": "Call to action accents"
      }
    ]
  },
  {
    "name": "Little Rockers \u00b7 Mint",
    "program": "Little Rockers",
    "colors": [
      "#C8EBCF",
      "#FAF6F0",
      "#185841",
      "#FFDA00"
    ],
    "roles": [
      {
        "key": "dominant",
        "color": "#C8EBCF",
        "pct": 50,
        "application": "Main background and panels"
      },
      {
        "key": "secondary",
        "color": "#FAF6F0",
        "pct": 25,
        "application": "Cards and content panels"
      },
      {
        "key": "accent",
        "color": "#185841",
        "pct": 15,
        "application": "Headlines and text on mint or cream"
      },
      {
        "key": "accent2",
        "color": "#FFDA00",
        "pct": 10,
        "application": "Instrument details and highlights"
      }
    ]
  }
]$colors$::jsonb;
  school_id uuid;
  saved jsonb;
  updated jsonb;
BEGIN
  SELECT b.tenant_id, b.design->'palettes' INTO STRICT school_id, saved
  FROM public.tenant_brand_design b JOIN public.tenants t ON t.id = b.tenant_id
  WHERE t.name = 'Headliner Music Academy' AND t.id = '00000000-0000-0000-0000-000000000001'
  FOR UPDATE OF b;
  IF saved @> additions THEN RETURN; END IF;
  IF (SELECT jsonb_agg(item->>'name' ORDER BY pos)
      FROM jsonb_array_elements(saved) WITH ORDINALITY AS a(item, pos))
      IS DISTINCT FROM '["Band Program","Private Lessons","Summer Camp","Tiny Keys","Mini Beats","Little Rockers","Music & Me","Website"]'::jsonb THEN
    RAISE EXCEPTION 'Palette list has changed. Review the current library before adding schemes.';
  END IF;
  updated := jsonb_insert(saved, '{5}', additions->0);
  updated := jsonb_insert(updated, '{6}', additions->1);
  UPDATE public.tenant_brand_design
  SET design = jsonb_set(design, '{palettes}', updated), revision = gen_random_uuid()
  WHERE tenant_id = school_id;
END;
$schemes$;

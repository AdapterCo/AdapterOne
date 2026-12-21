-- KSEL-007 (informação nutricional cadastrada) and KSEL-008 (alergênicos cadastrados).
-- Only what the establishment registers is stored and shown; nothing is inferred. NULL nutrient = not informed.
-- Grams are stored in decigrams (scale 1: 12.5 g = 125), sodium in milligrams, energy in kcal. No floats.
ALTER TABLE products
  ADD COLUMN allergens text[] NOT NULL DEFAULT '{}',
  ADD COLUMN may_contain text[] NOT NULL DEFAULT '{}',
  ADD COLUMN nutrition_portion text,
  ADD COLUMN energy_kcal integer CHECK (energy_kcal BETWEEN 0 AND 9999),
  ADD COLUMN carbohydrates_dg integer CHECK (carbohydrates_dg BETWEEN 0 AND 99999),
  ADD COLUMN total_sugars_dg integer CHECK (total_sugars_dg BETWEEN 0 AND 99999),
  ADD COLUMN added_sugars_dg integer CHECK (added_sugars_dg BETWEEN 0 AND 99999),
  ADD COLUMN proteins_dg integer CHECK (proteins_dg BETWEEN 0 AND 99999),
  ADD COLUMN total_fat_dg integer CHECK (total_fat_dg BETWEEN 0 AND 99999),
  ADD COLUMN saturated_fat_dg integer CHECK (saturated_fat_dg BETWEEN 0 AND 99999),
  ADD COLUMN trans_fat_dg integer CHECK (trans_fat_dg BETWEEN 0 AND 99999),
  ADD COLUMN fiber_dg integer CHECK (fiber_dg BETWEEN 0 AND 99999),
  ADD COLUMN sodium_mg integer CHECK (sodium_mg BETWEEN 0 AND 99999);

ALTER TABLE products
  ADD CONSTRAINT products_allergens_ck CHECK (
    allergens <@ ARRAY['GLUTEN','LACTOSE','WHEAT','RYE','BARLEY','OATS','CRUSTACEANS','EGGS','FISH','PEANUTS','SOY','MILK',
      'ALMONDS','HAZELNUTS','CASHEWS','BRAZIL_NUTS','MACADAMIAS','WALNUTS','PECANS','PISTACHIOS','PINE_NUTS','CHESTNUTS','NATURAL_LATEX']::text[]
    AND may_contain <@ ARRAY['GLUTEN','LACTOSE','WHEAT','RYE','BARLEY','OATS','CRUSTACEANS','EGGS','FISH','PEANUTS','SOY','MILK',
      'ALMONDS','HAZELNUTS','CASHEWS','BRAZIL_NUTS','MACADAMIAS','WALNUTS','PECANS','PISTACHIOS','PINE_NUTS','CHESTNUTS','NATURAL_LATEX']::text[]
    AND NOT (allergens && may_contain)),
  ADD CONSTRAINT products_nutrition_ck CHECK (
    (nutrition_portion IS NULL AND num_nonnulls(energy_kcal, carbohydrates_dg, total_sugars_dg, added_sugars_dg, proteins_dg,
      total_fat_dg, saturated_fat_dg, trans_fat_dg, fiber_dg, sodium_mg) = 0)
    OR (char_length(nutrition_portion) BETWEEN 1 AND 60 AND num_nonnulls(energy_kcal, carbohydrates_dg, total_sugars_dg,
      added_sugars_dg, proteins_dg, total_fat_dg, saturated_fat_dg, trans_fat_dg, fiber_dg, sodium_mg) >= 1));

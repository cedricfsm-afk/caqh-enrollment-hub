/** Other names people write for the pre-loaded payers, used to match imported rows. Names are never changed. */
export const SEED_PAYER_ALIASES: Record<string, string[]> = {
  aetna: ['Aetna Health'],
  amerigroup: ['Amerigroup', 'Wellpoint', 'Amerigroup Texas', 'Wellpoint Texas'],
  bcbs: ['Blue Cross Blue Shield', 'BCBSTX', 'BCBS TX', 'BCBS of Texas', 'BCBS Texas', 'Blue Cross Blue Shield of Texas', 'Blue Cross and Blue Shield of Texas', 'Blue Cross'],
  bsw: ['BSW', 'First Care', 'FirstCare', 'Baylor Scott & White', 'Baylor Scott & White Health Plan', 'BSWHP', 'Scott & White Health Plan'],
  cigna: ['Cigna Healthcare', 'Cigna Health'],
  medicare: ['Medicare Part B', 'PECOS', 'Traditional Medicare', 'Original Medicare'],
  molina: ['Molina Healthcare', 'Molina Healthcare of Texas', 'Molina Texas'],
  multiplan: ['Multi Plan', 'MultiPlan PHCS'],
  superior: ['Superior HealthPlan', 'Superior Health Plan'],
  tmhp: ['Texas Medicaid', 'Texas Medicaid & Healthcare Partnership', 'Medicaid TMHP', 'TMHP Medicaid'],
  triwest: ['TriWest', 'TriWest Healthcare'],
  uhc: ['United Healthcare', 'UnitedHealthcare', 'United Health Care', 'United'],
  wellmed: ['WellMed Medical Management', 'WellMed Medical'],
};

/** Every other name a payer goes by: the built-in ones plus those saved on the payer. */
export const otherNames = (p: { payer_id: string; aliases?: string[] }): string[] => [...(SEED_PAYER_ALIASES[p.payer_id] ?? []), ...(p.aliases ?? [])];

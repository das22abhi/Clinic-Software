export interface EssentialMedicineSeed {
  id: string;
  code: string;
  name: string;
  genericName: string;
  form: string;
  strength: string;
  category: string;
}

export interface EssentialLabTestSeed {
  id: string;
  code: string;
  name: string;
  category: string;
  sampleType: string;
  turnaroundHours: number;
}

export interface EssentialImagingSeed {
  id: string;
  code: string;
  name: string;
  modality: string;
  bodyPart: string;
}

export interface EssentialProcedureSeed {
  id: string;
  code: string;
  name: string;
  department: string;
  durationMinutes: number;
}

/**
 * Comprehensive Essential Outpatient Formulary (65 Core Medicines)
 * Validated against firebase-blueprint.json & firestore.rules constraints.
 */
export const ESSENTIAL_MEDICINES: EssentialMedicineSeed[] = [
  // Analgesics, Antipyretics & Anti-inflammatory
  { id: 'med_para', code: 'MED-101', name: 'Paracetamol 650mg', genericName: 'Acetaminophen', form: 'Tablet', strength: '650mg', category: 'Analgesic' },
  { id: 'med_para500', code: 'MED-102', name: 'Paracetamol 500mg', genericName: 'Acetaminophen', form: 'Tablet', strength: '500mg', category: 'Analgesic' },
  { id: 'med_ibu400', code: 'MED-103', name: 'Ibuprofen 400mg', genericName: 'Ibuprofen', form: 'Tablet', strength: '400mg', category: 'NSAID' },
  { id: 'med_aceclo', code: 'MED-104', name: 'Aceclofenac 100mg + Paracetamol 325mg', genericName: 'Aceclofenac / Paracetamol', form: 'Tablet', strength: '100mg/325mg', category: 'NSAID' },
  { id: 'med_diclo50', code: 'MED-105', name: 'Diclofenac Sodium 50mg', genericName: 'Diclofenac Sodium', form: 'Tablet', strength: '50mg', category: 'NSAID' },
  { id: 'med_naprox', code: 'MED-106', name: 'Naproxen 500mg', genericName: 'Naproxen', form: 'Tablet', strength: '500mg', category: 'NSAID' },
  { id: 'med_etori90', code: 'MED-107', name: 'Etoricoxib 90mg', genericName: 'Etoricoxib', form: 'Tablet', strength: '90mg', category: 'NSAID' },
  { id: 'med_tramadol', code: 'MED-108', name: 'Tramadol 37.5mg + Paracetamol 325mg', genericName: 'Tramadol / Paracetamol', form: 'Tablet', strength: '37.5mg/325mg', category: 'Analgesic' },

  // Antibiotics & Anti-infectives
  { id: 'med_amox', code: 'MED-109', name: 'Amoxicillin 500mg', genericName: 'Amoxicillin', form: 'Capsule', strength: '500mg', category: 'Antibiotic' },
  { id: 'med_amoxclav', code: 'MED-110', name: 'Amoxicillin 500mg + Clavulanate 125mg', genericName: 'Co-amoxiclav', form: 'Tablet', strength: '625mg', category: 'Antibiotic' },
  { id: 'med_azith', code: 'MED-111', name: 'Azithromycin 500mg', genericName: 'Azithromycin', form: 'Tablet', strength: '500mg', category: 'Antibiotic' },
  { id: 'med_cefix200', code: 'MED-112', name: 'Cefixime 200mg', genericName: 'Cefixime', form: 'Tablet', strength: '200mg', category: 'Antibiotic' },
  { id: 'med_cefpod200', code: 'MED-113', name: 'Cefpodoxime Proxetil 200mg', genericName: 'Cefpodoxime', form: 'Tablet', strength: '200mg', category: 'Antibiotic' },
  { id: 'med_cipro500', code: 'MED-114', name: 'Ciprofloxacin 500mg', genericName: 'Ciprofloxacin', form: 'Tablet', strength: '500mg', category: 'Antibiotic' },
  { id: 'med_levo500', code: 'MED-115', name: 'Levofloxacin 500mg', genericName: 'Levofloxacin', form: 'Tablet', strength: '500mg', category: 'Antibiotic' },
  { id: 'med_doxy100', code: 'MED-116', name: 'Doxycycline 100mg', genericName: 'Doxycycline Hyclate', form: 'Capsule', strength: '100mg', category: 'Antibiotic' },
  { id: 'med_metro400', code: 'MED-117', name: 'Metronidazole 400mg', genericName: 'Metronidazole', form: 'Tablet', strength: '400mg', category: 'Antibiotic' },
  { id: 'med_nitrof100', code: 'MED-118', name: 'Nitrofurantoin 100mg SR', genericName: 'Nitrofurantoin', form: 'Capsule', strength: '100mg', category: 'Antibiotic' },
  { id: 'med_fluco150', code: 'MED-119', name: 'Fluconazole 150mg', genericName: 'Fluconazole', form: 'Tablet', strength: '150mg', category: 'Antifungal' },
  { id: 'med_alben400', code: 'MED-120', name: 'Albendazole 400mg', genericName: 'Albendazole', form: 'Tablet', strength: '400mg', category: 'Anthelmintic' },
  { id: 'med_oselta75', code: 'MED-121', name: 'Oseltamivir 75mg', genericName: 'Oseltamivir Phosphate', form: 'Capsule', strength: '75mg', category: 'Antiviral' },

  // Antidiabetic & Endocrine
  { id: 'med_metf', code: 'MED-122', name: 'Metformin 500mg SR', genericName: 'Metformin HCl', form: 'Tablet', strength: '500mg', category: 'Antidiabetic' },
  { id: 'med_metf1000', code: 'MED-123', name: 'Metformin 1000mg SR', genericName: 'Metformin HCl', form: 'Tablet', strength: '1000mg', category: 'Antidiabetic' },
  { id: 'med_glime1', code: 'MED-124', name: 'Glimepiride 1mg', genericName: 'Glimepiride', form: 'Tablet', strength: '1mg', category: 'Antidiabetic' },
  { id: 'med_glime2', code: 'MED-125', name: 'Glimepiride 2mg + Metformin 500mg', genericName: 'Glimepiride / Metformin', form: 'Tablet', strength: '2mg/500mg', category: 'Antidiabetic' },
  { id: 'med_sita100', code: 'MED-126', name: 'Sitagliptin 100mg', genericName: 'Sitagliptin', form: 'Tablet', strength: '100mg', category: 'Antidiabetic' },
  { id: 'med_vilda50', code: 'MED-127', name: 'Vildagliptin 50mg + Metformin 500mg', genericName: 'Vildagliptin / Metformin', form: 'Tablet', strength: '50mg/500mg', category: 'Antidiabetic' },
  { id: 'med_dapa10', code: 'MED-128', name: 'Dapagliflozin 10mg', genericName: 'Dapagliflozin', form: 'Tablet', strength: '10mg', category: 'Antidiabetic' },
  { id: 'med_empa10', code: 'MED-129', name: 'Empagliflozin 10mg', genericName: 'Empagliflozin', form: 'Tablet', strength: '10mg', category: 'Antidiabetic' },
  { id: 'med_glargine', code: 'MED-130', name: 'Insulin Glargine 100 IU/mL', genericName: 'Insulin Glargine', form: 'Injection Pen', strength: '100 IU/mL', category: 'Antidiabetic' },
  { id: 'med_levo25', code: 'MED-131', name: 'Levothyroxine 25mcg', genericName: 'Levothyroxine Sodium', form: 'Tablet', strength: '25mcg', category: 'Thyroid' },
  { id: 'med_levo50', code: 'MED-132', name: 'Levothyroxine 50mcg', genericName: 'Levothyroxine Sodium', form: 'Tablet', strength: '50mcg', category: 'Thyroid' },
  { id: 'med_levo100', code: 'MED-133', name: 'Levothyroxine 100mcg', genericName: 'Levothyroxine Sodium', form: 'Tablet', strength: '100mcg', category: 'Thyroid' },

  // Cardiovascular, Antihypertensive & Lipid-Lowering
  { id: 'med_amlod', code: 'MED-134', name: 'Amlodipine 5mg', genericName: 'Amlodipine Besylate', form: 'Tablet', strength: '5mg', category: 'Cardiovascular' },
  { id: 'med_telmi40', code: 'MED-135', name: 'Telmisartan 40mg', genericName: 'Telmisartan', form: 'Tablet', strength: '40mg', category: 'Cardiovascular' },
  { id: 'med_telmi_am', code: 'MED-136', name: 'Telmisartan 40mg + Amlodipine 5mg', genericName: 'Telmisartan / Amlodipine', form: 'Tablet', strength: '40mg/5mg', category: 'Cardiovascular' },
  { id: 'med_losar50', code: 'MED-137', name: 'Losartan 50mg', genericName: 'Losartan Potassium', form: 'Tablet', strength: '50mg', category: 'Cardiovascular' },
  { id: 'med_ramip5', code: 'MED-138', name: 'Ramipril 5mg', genericName: 'Ramipril', form: 'Capsule', strength: '5mg', category: 'Cardiovascular' },
  { id: 'med_metop25', code: 'MED-139', name: 'Metoprolol Succinate 25mg XL', genericName: 'Metoprolol Succinate', form: 'Tablet', strength: '25mg', category: 'Cardiovascular' },
  { id: 'med_metop50', code: 'MED-140', name: 'Metoprolol Succinate 50mg XL', genericName: 'Metoprolol Succinate', form: 'Tablet', strength: '50mg', category: 'Cardiovascular' },
  { id: 'med_bisop5', code: 'MED-141', name: 'Bisoprolol 5mg', genericName: 'Bisoprolol Fumarate', form: 'Tablet', strength: '5mg', category: 'Cardiovascular' },
  { id: 'med_hctz12', code: 'MED-142', name: 'Hydrochlorothiazide 12.5mg', genericName: 'Hydrochlorothiazide', form: 'Tablet', strength: '12.5mg', category: 'Diuretic' },
  { id: 'med_furo40', code: 'MED-143', name: 'Furosemide 40mg', genericName: 'Furosemide', form: 'Tablet', strength: '40mg', category: 'Diuretic' },
  { id: 'med_atorv', code: 'MED-144', name: 'Atorvastatin 20mg', genericName: 'Atorvastatin Calcium', form: 'Tablet', strength: '20mg', category: 'Lipid-Lowering' },
  { id: 'med_rosu10', code: 'MED-145', name: 'Rosuvastatin 10mg', genericName: 'Rosuvastatin Calcium', form: 'Tablet', strength: '10mg', category: 'Lipid-Lowering' },
  { id: 'med_aspirin75', code: 'MED-146', name: 'Aspirin 75mg Gastro-Resistant', genericName: 'Acetylsalicylic Acid', form: 'Tablet', strength: '75mg', category: 'Antiplatelet' },
  { id: 'med_clopi75', code: 'MED-147', name: 'Clopidogrel 75mg', genericName: 'Clopidogrel Bisulfate', form: 'Tablet', strength: '75mg', category: 'Antiplatelet' },

  // Gastrointestinal & Antiemetics
  { id: 'med_panto', code: 'MED-148', name: 'Pantoprazole 40mg', genericName: 'Pantoprazole Sodium', form: 'Tablet', strength: '40mg', category: 'Gastrointestinal' },
  { id: 'med_panto_d', code: 'MED-149', name: 'Pantoprazole 40mg + Domperidone 30mg SR', genericName: 'Pantoprazole / Domperidone', form: 'Capsule', strength: '40mg/30mg', category: 'Gastrointestinal' },
  { id: 'med_rabe20', code: 'MED-150', name: 'Rabeprazole 20mg', genericName: 'Rabeprazole Sodium', form: 'Tablet', strength: '20mg', category: 'Gastrointestinal' },
  { id: 'med_ondan4', code: 'MED-151', name: 'Ondansetron 4mg MD', genericName: 'Ondansetron', form: 'Tablet', strength: '4mg', category: 'Antiemetic' },
  { id: 'med_ors', code: 'MED-152', name: 'Oral Rehydration Salts (WHO Formula)', genericName: 'Electrolyte Powder', form: 'Sachet', strength: '21.8g', category: 'Gastrointestinal' },
  { id: 'med_lactulose', code: 'MED-153', name: 'Lactulose Solution 10g/15mL', genericName: 'Lactulose', form: 'Syrup', strength: '10g/15mL', category: 'Gastrointestinal' },
  { id: 'med_dicyclom', code: 'MED-154', name: 'Dicyclomine 10mg + Mefenamic Acid 250mg', genericName: 'Dicyclomine / Mefenamic', form: 'Tablet', strength: '10mg/250mg', category: 'Antispasmodic' },

  // Respiratory, Allergy & ENT
  { id: 'med_cetir', code: 'MED-155', name: 'Cetirizine 10mg', genericName: 'Cetirizine HCl', form: 'Tablet', strength: '10mg', category: 'Antihistamine' },
  { id: 'med_levo_mont', code: 'MED-156', name: 'Montelukast 10mg + Levocetirizine 5mg', genericName: 'Montelukast / Levocetirizine', form: 'Tablet', strength: '10mg/5mg', category: 'Respiratory' },
  { id: 'med_fexo120', code: 'MED-157', name: 'Fexofenadine 120mg', genericName: 'Fexofenadine HCl', form: 'Tablet', strength: '120mg', category: 'Antihistamine' },
  { id: 'med_salb_inh', code: 'MED-158', name: 'Salbutamol 100mcg Inhaler', genericName: 'Salbutamol Sulfate', form: 'Inhaler', strength: '100mcg', category: 'Bronchodilator' },
  { id: 'med_bude_form', code: 'MED-159', name: 'Budesonide 200mcg + Formoterol 6mcg', genericName: 'Budesonide / Formoterol', form: 'Inhaler', strength: '200/6mcg', category: 'Respiratory' },
  { id: 'med_flut_nasal', code: 'MED-160', name: 'Fluticasone Furoate Nasal Spray', genericName: 'Fluticasone Furoate', form: 'Nasal Spray', strength: '27.5mcg', category: 'ENT' },

  // Vitamins, Supplements, Neurology & Steroids
  { id: 'med_vitd60k', code: 'MED-161', name: 'Cholecalciferol (Vitamin D3) 60,000 IU', genericName: 'Cholecalciferol', form: 'Capsule', strength: '60000 IU', category: 'Supplement' },
  { id: 'med_vitb12', code: 'MED-162', name: 'Methylcobalamin 1500mcg', genericName: 'Methylcobalamin', form: 'Tablet', strength: '1500mcg', category: 'Supplement' },
  { id: 'med_calc_d3', code: 'MED-163', name: 'Calcium Carbonate 500mg + Vitamin D3', genericName: 'Calcium / Vit D3', form: 'Tablet', strength: '500mg/250IU', category: 'Supplement' },
  { id: 'med_iron_folic', code: 'MED-164', name: 'Ferrous Ascorbate 100mg + Folic Acid 1.5mg', genericName: 'Iron / Folic Acid', form: 'Tablet', strength: '100mg/1.5mg', category: 'Hematinic' },
  { id: 'med_pregab75', code: 'MED-165', name: 'Pregabalin 75mg + Methylcobalamin 750mcg', genericName: 'Pregabalin / B12', form: 'Capsule', strength: '75mg/750mcg', category: 'Neurology' },
];

/**
 * Comprehensive Essential Laboratory Investigations (48 Core Tests)
 */
export const ESSENTIAL_LAB_TESTS: EssentialLabTestSeed[] = [
  // Hematology & Coagulation
  { id: 'lab_cbc', code: 'LAB-201', name: 'Complete Blood Count (CBC)', category: 'Hematology', sampleType: 'EDTA Whole Blood', turnaroundHours: 4 },
  { id: 'lab_esr', code: 'LAB-202', name: 'Erythrocyte Sedimentation Rate (ESR)', category: 'Hematology', sampleType: 'EDTA Whole Blood', turnaroundHours: 4 },
  { id: 'lab_pbs', code: 'LAB-203', name: 'Peripheral Blood Smear (PBS)', category: 'Hematology', sampleType: 'EDTA Whole Blood', turnaroundHours: 6 },
  { id: 'lab_retic', code: 'LAB-204', name: 'Reticulocyte Count', category: 'Hematology', sampleType: 'EDTA Whole Blood', turnaroundHours: 6 },
  { id: 'lab_ptinr', code: 'LAB-205', name: 'Prothrombin Time & INR (PT/INR)', category: 'Coagulation', sampleType: 'Citrate Plasma', turnaroundHours: 4 },
  { id: 'lab_aptt', code: 'LAB-206', name: 'Activated Partial Thromboplastin Time (aPTT)', category: 'Coagulation', sampleType: 'Citrate Plasma', turnaroundHours: 4 },
  { id: 'lab_ddimer', code: 'LAB-207', name: 'D-Dimer (Quantitative)', category: 'Coagulation', sampleType: 'Citrate Plasma', turnaroundHours: 6 },
  { id: 'lab_bloodgrp', code: 'LAB-208', name: 'Blood Grouping & Rh Typing (ABO/Rh)', category: 'Hematology', sampleType: 'EDTA Whole Blood', turnaroundHours: 2 },

  // Diabetes & Glycemic Control
  { id: 'lab_fbs', code: 'LAB-209', name: 'Fasting Blood Glucose (FBS)', category: 'Biochemistry', sampleType: 'Fluoride Plasma', turnaroundHours: 2 },
  { id: 'lab_ppbs', code: 'LAB-210', name: 'Post-Prandial Blood Glucose (PPBS)', category: 'Biochemistry', sampleType: 'Fluoride Plasma', turnaroundHours: 2 },
  { id: 'lab_rbs', code: 'LAB-211', name: 'Random Blood Glucose (RBS)', category: 'Biochemistry', sampleType: 'Fluoride Plasma', turnaroundHours: 2 },
  { id: 'lab_hba1c', code: 'LAB-212', name: 'HbA1c (Glycated Hemoglobin)', category: 'Biochemistry', sampleType: 'EDTA Whole Blood', turnaroundHours: 6 },
  { id: 'lab_ogtt', code: 'LAB-213', name: 'Oral Glucose Tolerance Test (75g OGTT)', category: 'Biochemistry', sampleType: 'Fluoride Plasma', turnaroundHours: 6 },
  { id: 'lab_insulin_f', code: 'LAB-214', name: 'Fasting Serum Insulin & HOMA-IR', category: 'Endocrinology', sampleType: 'Serum', turnaroundHours: 12 },

  // Renal, Electrolytes & Urinalysis
  { id: 'lab_kft', code: 'LAB-215', name: 'Kidney Function Test (KFT / RFT Panel)', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 6 },
  { id: 'lab_creat', code: 'LAB-216', name: 'Serum Creatinine & eGFR', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 4 },
  { id: 'lab_uric', code: 'LAB-217', name: 'Serum Uric Acid', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 4 },
  { id: 'lab_elec', code: 'LAB-218', name: 'Serum Electrolytes (Na+, K+, Cl-)', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 4 },
  { id: 'lab_urine_re', code: 'LAB-219', name: 'Urine Routine & Microscopy (Urine R/E)', category: 'Clinical Pathology', sampleType: 'Midstream Urine', turnaroundHours: 4 },
  { id: 'lab_uacr', code: 'LAB-220', name: 'Urine Microalbumin / Creatinine Ratio (UACR)', category: 'Biochemistry', sampleType: 'Spot Urine', turnaroundHours: 8 },
  { id: 'lab_urine_cs', code: 'LAB-221', name: 'Urine Culture & Sensitivity', category: 'Microbiology', sampleType: 'Sterile Urine', turnaroundHours: 48 },

  // Liver & Pancreatic Panel
  { id: 'lab_lft', code: 'LAB-222', name: 'Liver Function Test (LFT Complete)', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 6 },
  { id: 'lab_cmp', code: 'LAB-223', name: 'Comprehensive Metabolic Panel (CMP)', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 6 },
  { id: 'lab_ggt', code: 'LAB-224', name: 'Gamma-Glutamyl Transferase (GGT)', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 6 },
  { id: 'lab_amylase', code: 'LAB-225', name: 'Serum Amylase & Lipase', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 6 },

  // Lipid & Cardiac Biomarkers
  { id: 'lab_lipid', code: 'LAB-226', name: 'Fasting Lipid Profile', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 8 },
  { id: 'lab_tropi', code: 'LAB-227', name: 'High-Sensitivity Troponin-I (hs-TnI)', category: 'Cardiac Markers', sampleType: 'Serum', turnaroundHours: 2 },
  { id: 'lab_ntprobnp', code: 'LAB-228', name: 'NT-proBNP (Heart Failure Marker)', category: 'Cardiac Markers', sampleType: 'EDTA Plasma', turnaroundHours: 6 },
  { id: 'lab_cpkmb', code: 'LAB-229', name: 'Creatine Kinase-MB (CK-MB)', category: 'Cardiac Markers', sampleType: 'Serum', turnaroundHours: 4 },
  { id: 'lab_homocys', code: 'LAB-230', name: 'Serum Homocysteine', category: 'Cardiac Markers', sampleType: 'Serum', turnaroundHours: 12 },

  // Thyroid, Vitamins & Nutritional Markers
  { id: 'lab_tsh', code: 'LAB-231', name: 'Thyroid Stimulating Hormone (TSH)', category: 'Endocrinology', sampleType: 'Serum', turnaroundHours: 8 },
  { id: 'lab_tft', code: 'LAB-232', name: 'Thyroid Profile (Free T3, Free T4, TSH)', category: 'Endocrinology', sampleType: 'Serum', turnaroundHours: 12 },
  { id: 'lab_antitpo', code: 'LAB-233', name: 'Anti-TPO Antibodies', category: 'Endocrinology', sampleType: 'Serum', turnaroundHours: 24 },
  { id: 'lab_vitd', code: 'LAB-234', name: '25-Hydroxy Vitamin D Total', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 12 },
  { id: 'lab_vitb12', code: 'LAB-235', name: 'Vitamin B12 (Cyanocobalamin)', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 12 },
  { id: 'lab_calcium', code: 'LAB-236', name: 'Serum Calcium & Phosphorus', category: 'Biochemistry', sampleType: 'Serum', turnaroundHours: 6 },
  { id: 'lab_iron', code: 'LAB-237', name: 'Iron Profile (Iron, TIBC, Ferritin)', category: 'Hematology', sampleType: 'Serum', turnaroundHours: 12 },

  // Inflammatory, Infectious & Serology
  { id: 'lab_crp', code: 'LAB-238', name: 'C-Reactive Protein (hs-CRP)', category: 'Immunology', sampleType: 'Serum', turnaroundHours: 6 },
  { id: 'lab_dengue', code: 'LAB-239', name: 'Dengue NS1 Antigen & IgM/IgG', category: 'Serology', sampleType: 'Serum', turnaroundHours: 4 },
  { id: 'lab_malaria', code: 'LAB-240', name: 'Malaria Parasite Antigen (MP Card)', category: 'Microbiology', sampleType: 'EDTA Whole Blood', turnaroundHours: 2 },
  { id: 'lab_typhoid', code: 'LAB-241', name: 'Typhidot IgM / Widal Test', category: 'Serology', sampleType: 'Serum', turnaroundHours: 4 },
  { id: 'lab_hbsag', code: 'LAB-242', name: 'Hepatitis B Surface Antigen (HBsAg)', category: 'Serology', sampleType: 'Serum', turnaroundHours: 6 },
  { id: 'lab_hcv', code: 'LAB-243', name: 'Anti-HCV Antibody Screening', category: 'Serology', sampleType: 'Serum', turnaroundHours: 6 },
  { id: 'lab_hiv', code: 'LAB-244', name: 'HIV 1 & 2 Antibody/Antigen Combo', category: 'Serology', sampleType: 'Serum', turnaroundHours: 8 },
  { id: 'lab_stool_re', code: 'LAB-245', name: 'Stool Routine & Occult Blood', category: 'Clinical Pathology', sampleType: 'Stool Sample', turnaroundHours: 6 },

  // Autoimmune & Specialty Screening
  { id: 'lab_ra', code: 'LAB-246', name: 'Rheumatoid Factor (RA Quantitative)', category: 'Immunology', sampleType: 'Serum', turnaroundHours: 12 },
  { id: 'lab_ana', code: 'LAB-247', name: 'Antinuclear Antibody (ANA by IFA)', category: 'Immunology', sampleType: 'Serum', turnaroundHours: 24 },
  { id: 'lab_psa', code: 'LAB-248', name: 'Total Prostate Specific Antigen (PSA)', category: 'Tumor Markers', sampleType: 'Serum', turnaroundHours: 12 },
];

/**
 * Comprehensive Essential Radiology & Imaging Studies (24 Studies)
 */
export const ESSENTIAL_IMAGING: EssentialImagingSeed[] = [
  { id: 'img_cxr', code: 'IMG-301', name: 'Chest X-Ray (PA View)', modality: 'X-Ray', bodyPart: 'Chest' },
  { id: 'img_xr_cspine', code: 'IMG-302', name: 'X-Ray Cervical Spine (AP & Lateral)', modality: 'X-Ray', bodyPart: 'Cervical Spine' },
  { id: 'img_xr_lspine', code: 'IMG-303', name: 'X-Ray Lumbosacral Spine (AP & Lateral)', modality: 'X-Ray', bodyPart: 'Lumbar Spine' },
  { id: 'img_xr_knee', code: 'IMG-304', name: 'X-Ray Knee Joint (Standing AP/Lat)', modality: 'X-Ray', bodyPart: 'Knee' },
  { id: 'img_xr_shoulder', code: 'IMG-305', name: 'X-Ray Shoulder Joint (AP View)', modality: 'X-Ray', bodyPart: 'Shoulder' },
  { id: 'img_xr_kub', code: 'IMG-306', name: 'X-Ray KUB (Kidney, Ureter, Bladder)', modality: 'X-Ray', bodyPart: 'Abdomen' },
  { id: 'img_xr_pns', code: 'IMG-307', name: 'X-Ray Paranasal Sinuses (Water View)', modality: 'X-Ray', bodyPart: 'Sinuses' },
  { id: 'img_usg', code: 'IMG-308', name: 'Ultrasound Whole Abdomen', modality: 'Ultrasound', bodyPart: 'Abdomen' },
  { id: 'img_usg_kub', code: 'IMG-309', name: 'Ultrasound KUB with Post-Void Residual', modality: 'Ultrasound', bodyPart: 'Urinary Tract' },
  { id: 'img_usg_pelvis', code: 'IMG-310', name: 'Ultrasound Pelvis', modality: 'Ultrasound', bodyPart: 'Pelvis' },
  { id: 'img_usg_thyroid', code: 'IMG-311', name: 'High-Resolution Ultrasound Thyroid & Neck', modality: 'Ultrasound', bodyPart: 'Thyroid' },
  { id: 'img_echo', code: 'IMG-312', name: '2D Echocardiogram with Color Doppler', modality: 'Ultrasound', bodyPart: 'Heart' },
  { id: 'img_carotid_dop', code: 'IMG-313', name: 'Carotid & Vertebral Artery Color Doppler', modality: 'Doppler', bodyPart: 'Neck Vessels' },
  { id: 'img_venous_dop', code: 'IMG-314', name: 'Lower Limb Venous Doppler (DVT Rule-out)', modality: 'Doppler', bodyPart: 'Lower Limb' },
  { id: 'img_usg_obs', code: 'IMG-315', name: 'Obstetric Growth & Anomaly Scan', modality: 'Ultrasound', bodyPart: 'Pelvis' },
  { id: 'img_ct', code: 'IMG-316', name: 'HRCT Thorax (Chest)', modality: 'CT Scan', bodyPart: 'Thorax' },
  { id: 'img_ct_head', code: 'IMG-317', name: 'NCCT Brain / Head', modality: 'CT Scan', bodyPart: 'Brain' },
  { id: 'img_ct_abd', code: 'IMG-318', name: 'CECT Whole Abdomen & Pelvis', modality: 'CT Scan', bodyPart: 'Abdomen' },
  { id: 'img_ct_pns', code: 'IMG-319', name: 'CT Paranasal Sinuses (Coronal/Axial)', modality: 'CT Scan', bodyPart: 'Sinuses' },
  { id: 'img_mri_brain', code: 'IMG-320', name: 'MRI Brain (Plain / Contrast)', modality: 'MRI', bodyPart: 'Brain' },
  { id: 'img_mri', code: 'IMG-321', name: 'MRI Lumbosacral Spine', modality: 'MRI', bodyPart: 'Spine' },
  { id: 'img_mri_knee', code: 'IMG-322', name: 'MRI Knee Joint', modality: 'MRI', bodyPart: 'Knee' },
  { id: 'img_dexa', code: 'IMG-323', name: 'DEXA Bone Mineral Density Scan', modality: 'DEXA', bodyPart: 'Spine & Hip' },
  { id: 'img_mammo', code: 'IMG-324', name: 'Digital Bilateral Mammography', modality: 'Mammography', bodyPart: 'Breast' },
];

/**
 * Comprehensive Essential Outpatient Procedures (20 Procedures)
 */
export const ESSENTIAL_PROCEDURES: EssentialProcedureSeed[] = [
  { id: 'proc_ecg', code: 'PRC-401', name: '12-Lead Resting ECG', department: 'Cardiology', durationMinutes: 15 },
  { id: 'proc_tmt', code: 'PRC-402', name: 'Treadmill Exercise Stress Test (TMT)', department: 'Cardiology', durationMinutes: 40 },
  { id: 'proc_holter', code: 'PRC-403', name: '24-Hour Holter ECG Monitoring', department: 'Cardiology', durationMinutes: 30 },
  { id: 'proc_abpm', code: 'PRC-404', name: '24-Hour Ambulatory BP Monitoring (ABPM)', department: 'Cardiology', durationMinutes: 30 },
  { id: 'proc_neb', code: 'PRC-405', name: 'Nebulization Therapy', department: 'Pulmonology', durationMinutes: 20 },
  { id: 'proc_spiro', code: 'PRC-406', name: 'Pulmonary Spirometry (PFT)', department: 'Pulmonology', durationMinutes: 25 },
  { id: 'proc_spo2', code: 'PRC-407', name: 'Pulse Oximetry & 6-Minute Walk Test', department: 'Pulmonology', durationMinutes: 15 },
  { id: 'proc_glucometry', code: 'PRC-408', name: 'Point-of-Care Capillary Blood Glucose', department: 'General Medicine', durationMinutes: 5 },
  { id: 'proc_iv_infusion', code: 'PRC-409', name: 'IV Cannulation & Fluid Infusion', department: 'Outpatient', durationMinutes: 45 },
  { id: 'proc_im_inj', code: 'PRC-410', name: 'Intramuscular / Subcutaneous Injection', department: 'Outpatient', durationMinutes: 10 },
  { id: 'proc_vaccine', code: 'PRC-411', name: 'Adult Immunization / Vaccination', department: 'Preventive Care', durationMinutes: 15 },
  { id: 'proc_dress', code: 'PRC-412', name: 'Sterile Wound Dressing', department: 'Outpatient', durationMinutes: 20 },
  { id: 'proc_suture_rem', code: 'PRC-413', name: 'Suture / Staple Removal', department: 'Minor Surgery', durationMinutes: 15 },
  { id: 'proc_suture_rep', code: 'PRC-414', name: 'Minor Laceration Suturing', department: 'Minor Surgery', durationMinutes: 30 },
  { id: 'proc_ind', code: 'PRC-415', name: 'Abscess Incision & Drainage (I&D)', department: 'Minor Surgery', durationMinutes: 30 },
  { id: 'proc_ear_wax', code: 'PRC-416', name: 'Ear Syringing / Cerumen Removal', department: 'ENT', durationMinutes: 20 },
  { id: 'proc_nasal_pack', code: 'PRC-417', name: 'Anterior Nasal Packing (Epistaxis)', department: 'ENT', durationMinutes: 20 },
  { id: 'proc_cath', code: 'PRC-418', name: 'Foley Urinary Catheterization', department: 'Outpatient', durationMinutes: 25 },
  { id: 'proc_splint', code: 'PRC-419', name: 'Orthopedic Splinting / POP Cast Application', department: 'Orthopedics', durationMinutes: 35 },
  { id: 'proc_foot_screen', code: 'PRC-420', name: 'Diabetic Foot & Monofilament Screening', department: 'Endocrinology', durationMinutes: 20 },
];

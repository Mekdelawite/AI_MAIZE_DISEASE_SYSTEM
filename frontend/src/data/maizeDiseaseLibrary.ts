export type MaizeDiseaseLibraryEntry = {
  id: string;
  aiStatus: 'ai' | 'learning';
  name: { en: string; am: string };
  category: { en: string; am: string };
  symptoms: { en: string; am: string };
  development: { en: string; am: string };
  favorable: { en: string; am: string };
  damage: { en: string; am: string };
  management: { en: string; am: string };
  imageTone: 'emerald' | 'amber' | 'rose' | 'sky';
  sources: Array<{ label: string; url: string }>;
};

export const maizeDiseaseLibrary: MaizeDiseaseLibraryEntry[] = [
  {
    id: 'northern-leaf-blight',
    aiStatus: 'ai',
    name: { en: 'Northern Corn Leaf Blight (Blight)', am: 'የበቆሎ ቅጠል ማድረቂያ (ብላይት)' },
    category: { en: 'Fungal leaf disease', am: 'የቅጠል በሽታ (የፈንገስ)' },
    symptoms: { en: 'Long, cigar- or boat-shaped gray-green to tan lesions on leaves, often running parallel to leaf veins.', am: 'ቅጠሉ ላይ የጀልባ ወይም የሲጋራ ቅርጽ ያላቸው፣ ግራጫ-አረንጓዴ ወይም የደረቀ ቡኒ ቀለም ያላቸው ረጃጅም ምልክቶች ይታያሉ።' },
    development: { en: 'Fungal spores infect leaves and can spread in a crop by wind-driven rain and repeated moist periods.', am: 'በሽታው በንፋስና በዝናብ እንዲሁም ተደጋጋሚ እርጥበት ሲኖር ከአንድ ተክል ወደ ሌላው በቀላሉ ይተላለፋል።' },
    favorable: { en: 'Humid, moderately warm conditions and extended leaf wetness favor development.', am: 'እርጥበታማና ለስለስ ያለ ሞቃታማ አየር፣ እንዲሁም ቅጠሉ ለረዥም ጊዜ እርጥብ ሆኖ መቆየቱ በሽታውን ያስፋፋዋል።' },
    damage: { en: 'Severe leaf loss reduces photosynthesis and can lower grain fill and yield.', am: 'ቅጠሉ በጣም ሲደርቅ ተክሉ ምግብ ማዘጋጀት ስለሚያቅተው ፍሬው በደንብ አይሞላም፣ ምርቱም ይቀንሳል።' },
    management: { en: 'Use locally adapted resistant hybrids, rotate crops, manage residue, monitor fields and contact extension services for locally approved control guidance.', am: 'በሽታውን የሚቋቋሙ የበቆሎ ዝርያዎችን ይጠቀሙ፣ በየዓመቱ ሰብል ያፈራርቁ፣ የደረቀውን የበቆሎ ቅሪት ከማሳው ያስወግዱ ወይም ይቅበሩ፤ ተጨማሪ ምክር ለማግኘት የግብርና ባለሙያ ያማክሩ።' },
    imageTone: 'amber',
    sources: [
      { label: 'CABI Crop Protection Compendium: Exserohilum turcicum', url: 'https://www.cabi.org/isc/datasheet/46827' },
      { label: 'Crop Protection Network: Northern Corn Leaf Blight', url: 'https://cropprotectionnetwork.org/publications/northern-corn-leaf-blight' },
    ],
  },
  {
    id: 'common-rust',
    aiStatus: 'ai',
    name: { en: 'Common Rust', am: 'የበቆሎ ዝገት (ዋግ)' },
    category: { en: 'Fungal leaf disease', am: 'የቅጠል በሽታ (የፈንገስ)' },
    symptoms: { en: 'Small cinnamon-brown powdery pustules scattered on both leaf surfaces.', am: 'በቅጠሉ የላይኛውና የታችኛው ገጽ ላይ በእጅ ሲነኩ ዱቄት የሚመስሉ ቡናማ-ቀይ ትናንሽ እብጠቶች (ዝገት) ይታያሉ።' },
    development: { en: 'Wind-borne spores infect leaves; pustules release more spores during favorable weather.', am: 'የበሽታው ዱቄት በንፋስ እየተበተነ ወደ ሌሎች ቅጠሎች ያልፋል፤ የአየር ሁኔታው ሲመቸው ደግሞ በፍጥነት ይባዛል።' },
    favorable: { en: 'Cool to moderate temperatures with high humidity and frequent dew favor rust.', am: 'ቀዝቃዛ ወይም መካከለኛ ሙቀት፣ ከፍተኛ እርጥበት እና ጠዋት ጠዋት የሚኖር ጤዛ ለዝገት በሽታ ምቹ ናቸው።' },
    damage: { en: 'Heavy infection reduces leaf area and can reduce yield, especially on susceptible hybrids.', am: 'በሽታው ሲበዛ ቅጠሉን ስለሚበላው የበቆሎው እድገት ይዳከማል፣ በተለይም በቀላሉ በሚጠቁ ዝርያዎች ላይ ምርት ይቀንሳል።' },
    management: { en: 'Select tolerant hybrids, scout regularly, remove volunteer maize, and seek locally appropriate extension guidance before fungicide use.', am: 'ዝገትን የሚቋቋሙ ዝርያዎችን ይዝሩ፣ ማሳዎን በተደጋጋሚ ይጎብኙ፣ ያለፍላጎት በራሱ የበቀለ በቆሎ ካለ ያስወግዱ፤ መድኃኒት ከመርጨትዎ በፊት የግብርና ባለሙያ ያማክሩ።' },
    imageTone: 'rose',
    sources: [
      { label: 'CABI Compendium: Puccinia sorghi', url: 'https://www.cabi.org/isc/datasheet/45938' },
      { label: 'Crop Protection Network: Common Rust', url: 'https://cropprotectionnetwork.org/publications/common-rust' },
    ],
  },
  {
    id: 'gray-leaf-spot',
    aiStatus: 'ai',
    name: { en: 'Gray Leaf Spot', am: 'ግራጫ ቅጠል ነጠብጣብ' },
    category: { en: 'Fungal leaf disease', am: 'የቅጠል በሽታ (የፈንገስ)' },
    symptoms: { en: 'Rectangular gray to tan lesions bounded by leaf veins, often on lower leaves first.', am: 'ብዙውን ጊዜ መጀመሪያ ከታች ባሉት ቅጠሎች ላይ አራት ማዕዘን ቅርጽ ያላቸው ግራጫ ወይም ቡኒ ነጠብጣቦች ይታያሉ።' },
    development: { en: 'The fungus survives on residue and produces spores under repeated humid conditions.', am: 'በሽታው ከባለፈው ዓመት የቀሩ የበቆሎ አገዳና ቅጠሎች ላይ ይቆይና እርጥበታማ ጊዜ ሲመጣ ወደ አዲሱ ሰብል ይተላለፋል።' },
    favorable: { en: 'Warm, humid weather and long periods of leaf wetness favor infection.', am: 'ሞቃታማና እርጥበታማ የአየር ሁኔታ እንዲሁም ቅጠሉ ሳይደርቅ ለረዥም ጊዜ እርጥብ ሆኖ መቆየቱ በሽታውን ያበረታታል።' },
    damage: { en: 'Large lesions can kill leaves, reduce grain fill and cause substantial yield loss.', am: 'ነጠብጣቦቹ ሲሰፉና ሲገጣጠሙ ቅጠሉን ስለሚያደርቁት ፍሬው አይሞላም፣ ከፍተኛ የምርት መቀነስም ያስከትላል።' },
    management: { en: 'Use resistant hybrids, crop rotation and residue management; scout before critical growth stages and consult extension on approved controls.', am: 'በሽታውን የሚቋቋሙ ዝርያዎችን ይጠቀሙ፣ ሰብል ያፈራርቁ፣ የደረቁ ቅሪቶችን ያስወግዱ፤ በቆሎው አበባ ከማውጣቱ በፊት ማሳውን ይከታተሉና የግብርና ባለሙያ ያማክሩ።' },
    imageTone: 'sky',
    sources: [
      { label: 'CABI Compendium: Cercospora zeae-maydis', url: 'https://www.cabi.org/isc/datasheet/12148' },
      { label: 'Crop Protection Network: Gray Leaf Spot', url: 'https://cropprotectionnetwork.org/publications/gray-leaf-spot' },
    ],
  },
  {
    id: 'healthy',
    aiStatus: 'ai',
    name: { en: 'Healthy maize', am: 'ጤናማ በቆሎ' },
    category: { en: 'Healthy crop state', am: 'ጤናማ ሰብል' },
    symptoms: { en: 'Leaves are generally uniform green with no expanding lesions or unusual pustules, though other causes of stress may still exist.', am: 'ቅጠሎቹ አንድ ወጥ አረንጓዴ ናቸው፤ ምንም ዓይነት ነጠብጣብ፣ መድረቅ ወይም እብጠት የለባቸውም። ሆኖም ሌላ የእድገት ችግር ካለ ማሳውን ማየት ይገባል።' },
    development: { en: 'A healthy appearance is not a guarantee against future infection; monitor new growth and changes.', am: 'አሁን ጤናማ መምሰሉ ወደፊት አይታመምም ማለት ስላልሆነ አዲስ የሚወጡ ቅጠሎችንና ለውጦችን ሁሌም ይከታተሉ።' },
    favorable: { en: 'Good nutrition, suitable moisture and appropriate plant spacing support crop vigor; individual conditions still vary.', am: 'በቂ ማዳበሪያ፣ ተስማሚ ውሃ (ዝናብ) እና ትክክለኛ የመዝሪያ ርቀት ሰብሉ ጠንካራና ጤናማ እንዲሆን ያደርጋሉ።' },
    damage: { en: 'No disease damage is expected from a healthy plant, but nutrient deficiency or insect injury can resemble disease.', am: 'ጤናማ በቆሎ በበሽታ ምክንያት ጉዳት አይደርስበትም፤ ነገር ግን የማዳበሪያ እጥረት ወይም የተባይ ጉዳት ከበሽታ ጋር ሊመሳሰል ይችላል።' },
    management: { en: 'Maintain balanced nutrition and irrigation, scout regularly and keep records of field changes.', am: 'ማዳበሪያና ውሃ በልኩ ይስጡ፣ ማሳዎን በየጊዜው እየዞሩ ይመልከቱና የሚያዩዋቸውን ለውጦች ይከታተሉ።' },
    imageTone: 'emerald',
    sources: [
      { label: 'FAO: Integrated pest and crop management resources', url: 'https://www.fao.org/pest-and-pesticide-management/en/' },
    ],
  },
  {
    id: 'maize-lethal-necrosis',
    aiStatus: 'learning',
    name: { en: 'Maize lethal necrosis', am: 'የበቆሎ አድርቆ ገዳይ በሽታ (MLN)' },
    category: { en: 'Virus complex', am: 'ከባድ የቫይረስ በሽታ' },
    symptoms: { en: 'Yellow streaking or mottling that may progress to leaf drying and severe plant death; ear development can be poor.', am: 'ቅጠሉ ላይ ቢጫ መስመሮች ይወጣሉ፤ ከዚያም ቅጠሉ ይደርቅና ተክሉ ሊሞት ይችላል። የበቆሎው ራስ (እሸት) በደንብ አይይዝም።' },
    development: { en: 'MLN is associated with co-infection by maize viruses and can be spread by insect vectors that transmit maize viruses.', am: 'ይህ በሽታ በበቆሎ ላይ በሚገኙ ትናንሽ በራሪ ተባዮች (እንደ ትሪፕስና ቅማል ያሉ) ከታመመ ተክል ወደ ጤናማው ይተላለፋል።' },
    favorable: { en: 'Virus/vector presence and susceptible varieties favor outbreaks; local epidemiology matters.', am: 'ተላላኪ ተባዮች በማሳው መብዛታቸውና በሽታውን የማይቋቋሙ ዘሮችን መዝራት በሽታው በፍጥነት እንዲዛመት ያደርጋል።' },
    damage: { en: 'Can cause severe stunting, poor ear formation and very large yield losses.', am: 'ተክሉ እንዲቀጭጭ፣ ፍሬ እንዳይዝ እና ከፍተኛ የምርት መጥፋት እንዲከሰት ሊያደርግ ይችላል።' },
    management: { en: 'Use confirmed resistant/tolerant seed, control vector populations appropriately, remove infected plants where guidance recommends, and request local diagnostic confirmation.', am: 'የተረጋገጠ ምርጥ ዘር ይጠቀሙ፣ ተላላኪ ተባዮችን ይከላከሉ፣ የታመሙ ተክሎችን በግብርና ባለሙያ ምክር መሰረት ነቅለው ያስወግዱና አካባቢዎ ላለ ባለሙያ ያሳዩ።' },
    imageTone: 'rose',
    sources: [
      { label: 'CIMMYT: Maize lethal necrosis', url: 'https://www.cimmyt.org/news/maize-lethal-necrosis/' },
      { label: 'CABI Compendium: Maize lethal necrosis', url: 'https://www.cabi.org/isc/datasheet/119270' },
    ],
  },
  {
    id: 'maize-streak',
    aiStatus: 'learning',
    name: { en: 'Maize streak virus', am: 'የበቆሎ መስመር ቫይረስ (ስትሪክ)' },
    category: { en: 'Virus disease', am: 'የቫይረስ በሽታ' },
    symptoms: { en: 'Fine broken or continuous pale streaks along leaf veins, sometimes with stunting.', am: 'በቅጠሉ ርዝመት ላይ ቀጫጭን የተቆራረጡ ወይም ቀጥ ያሉ ነጣ ያሉ (ቢጫ) መስመሮች ይታያሉ፤ አንዳንዴም ተክሉ ይቀጭጫል።' },
    development: { en: 'Leafhoppers transmit the virus persistently from infected plants to maize.', am: 'ቅጠል ላይ የሚዘሉ ትናንሽ ነፍሳት (ቅጠል ዘላዮች) በሽታውን ከታመመ ተክል ወደ ጤናማው በቆሎ ያስተላልፋሉ።' },
    favorable: { en: 'Presence of vector leafhoppers and susceptible young plants increases risk.', am: 'ተላላኪ ነፍሳት መኖራቸውና በቆሎው ገና ጨቅላ (ትንሽ) እያለ መያዙ ጉዳቱን የከፋ ያደርገዋል።' },
    damage: { en: 'Early infection can cause severe stunting and major yield loss.', am: 'በለጋ እድሜው ከተያዘ ተክሉ ሳያድግ ይቀራል (ይቀጭጫል)፣ ምርቱም በጣም ይቀንሳል።' },
    management: { en: 'Use tolerant/resistant varieties, remove heavily infected plants where appropriate, plant early as locally advised and manage leafhopper vectors.', am: 'በሽታውን የሚቋቋሙ ዝርያዎችን ይዝሩ፣ በጣም የታመሙ ተክሎችን ነቅለው ያስወግዱ፣ በአካባቢው ምክር መሰረት ቀደም ብለው ይዝሩ እንዲሁም ተላላኪ ነፍሳትን ይከላከሉ።' },
    imageTone: 'amber',
    sources: [
      { label: 'CABI Compendium: Maize streak virus', url: 'https://www.cabi.org/isc/datasheet/35007' },
    ],
  },
  {
    id: 'common-smut',
    aiStatus: 'learning',
    name: { en: 'Common smut', am: 'የበቆሎ ጥቀርሻ (እብጠት)' },
    category: { en: 'Fungal ear/stem disease', am: 'የራስ ወይም የግንድ በሽታ (የፈንገስ)' },
    symptoms: { en: 'Large irregular gray-white galls later filled with dark powdery spores, often on ears but also tassels or stems.', am: 'በበቆሎው ራስ (እሸት)፣ በአበባው ወይም በግንዱ ላይ ትላልቅ ግራጫ-ነጭ እብጠቶች ይወጣሉ፤ በኋላም ሲፈነዱ ጥቁር ጥቀርሻ የመሰለ ዱቄት ይወጣቸዋል።' },
    development: { en: 'Soilborne spores germinate and infect actively growing tissue, especially after injury.', am: 'በአፈር ውስጥ የሚቆየው በሽታ በቆሎው በበረዶ ወይም በእርሻ መሳሪያ ሲጎዳ በቁስሉ በኩል ይገባና እብጠት ይፈጥራል።' },
    favorable: { en: 'Wounds and stress, including hail or mechanical injury, can increase infection.', am: 'የበረዶ መምታት፣ የአርም መሳሪያ ጉዳት ወይም ድርቅ ተክሉን ስለሚያዳክሙ ለበሽታው ያጋልጡታል።' },
    damage: { en: 'Ear or stem galls reduce marketable yield and can deform affected plants.', am: 'በራስ ወይም በግንድ ላይ የሚወጡት እብጠቶች ለገበያ የሚሆነውን ፍሬ ያበላሻሉ፣ የበቆሎውንም ቅርጽ ያጠማሉ።' },
    management: { en: 'Use resistant hybrids, avoid unnecessary wounding and remove/handle galls according to local extension advice.', am: 'በሽታውን የሚቋቋሙ ዝርያዎችን ይጠቀሙ፣ በቆሎው ሳይጎዳ በጥንቃቄ ይኮትኩቱ፣ እብጠቶቹ ሳይፈነዱና ጥቀርሻው ሳይበተን በግብርና ባለሙያ ምክር መሰረት ያስወግዱ።' },
    imageTone: 'emerald',
    sources: [
      { label: 'CABI Compendium: Ustilago maydis', url: 'https://www.cabi.org/isc/datasheet/56085' },
    ],
  },
];
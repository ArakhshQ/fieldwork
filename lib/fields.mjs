// Fields of work: how students say them, and which job titles belong to them. Shared by the search
// (lib/internships.mjs) and the public pages (lib/seo.mjs), so "computer science" finds the same
// software, security and infrastructure roles in both places.

const ENG = /\b(engineer(ing)?|mechanical|manufactur\w*|hardware|electrical|aerospace|robot\w*|embedded|firmware|avionics|propulsion)\b/i;
const CS = /\b(software|developer|swe|front.?end|back.?end|full.?stack|ios|android|security|cyber\w*|infrastructure|platform)\b/i;
const DATA = /\b(machine learning|ml|ai|data|analytics|deep learning)\b/i;

export const inComputerScience = (t) => CS.test(t) && !/mechanical|hardware|electrical/i.test(t);
export const inEngineering = (t) => ENG.test(t) && !CS.test(t) && !DATA.test(t);
export const inData = (t) => DATA.test(t);
export const inFinance = (t) => /\b(financ\w*|trading|trader|invest\w*|accounting|accountant|quant\w*|capital markets|economic\w*|audit|tax|treasury)\b/i.test(t);
export const inBusiness = (t) =>
  /\b(marketing|brand|social media|communications?|business|sales|account development|operations|people|recruiting|human resources|supply|strategy|partnerships?|policy)\b/i.test(t) &&
  !/\bengineer(ing)?\b/i.test(t);
export const inDesign = (t) => /\b(design|designer|ux|ui|creative)\b/i.test(t) && !/\b(engineer(ing)?|mechanical|electrical|hardware|chip|asic)\b/i.test(t);
export const inElectrical = (t) => /\b(electrical|electronics|hardware|fpga|asic|firmware|embedded|rf|antenna|avionics|mixed-signal|radio)\b/i.test(t);
export const inMechanical = (t) => /\b(mechanical|mechatronics|manufacturing|industrial engineer\w*|thermal|materials|cad|harness|propulsion|aerodynamics|automation (&|and) controls)\b/i.test(t);
export const inAerospace = (t) => /\b(aerospace|aerodynamics|avionics|propulsion|flight|satellite|spacecraft|payload|guidance|radiation effects|drone|antenna)\b/i.test(t);
export const inMarketing = (t) => /\b(marketing|brand|social media|communications?|content|community|advertising|public relations)\b/i.test(t) && !/\bengineer(ing)?\b/i.test(t);

const re = (r) => (t) => r.test(t);
const but = (yes, no) => (t) => yes.test(t) && !no.test(t);
// Longest and most specific first: the words a field uses up are gone before the next one looks.
// Each is [what students say, which titles belong, and sometimes: which roles at which employers do].
export const SPOKEN = [
  // Majors whose own name is rarely in a job title. Without these, "athletic training" found AI training
  // roles and "biology" or "psychology" found nothing.
  [/\b(athletic train(ing|er)|sports? (medicine|science|management|marketing)|exercise( (and|&) sports?)? science|kinesiology|athletics?|sports?|strength (and|&) conditioning)\b/g, re(/\b(sports?|athlet\w*|fitness|exercise|kinesiolog\w*|strength (and|&) conditioning)\b/i)],
  [/\b(political science|poli ?sci|politics|public (policy|administration|affairs)|international (relations|affairs|studies)|government( affairs| relations)?|policy)\b/g, but(/\b(politic\w*|policy|government|public affairs|legislative|advocacy|civic)\b/i, /\b(robot\w*|learning|engineer\w*|software|data)\b/i)],
  [/\b(environmental( (science|studies|engineering|policy))?|ecology|sustainability|conservation|climate( science)?|wildlife)\b/g, re(/\b(environmental|ecolog\w*|sustainab\w*|climate|conservation|wildlife|natural resources?|ehs)\b/i)],
  [/\b(psychology|behaviou?ral science|counseling|mental health)\b/g, re(/\b(psycholog\w*|behaviou?ral|mental health|counsel(ing|or)|(user|ux) research\w*)\b/i)],
  [/\b(public health|epidemiology|global health|health policy)\b/g, re(/\b((public|global|population) health|epidemiolog\w*|health (policy|equity|education|outcomes))\b/i)],
  [/\b(nursing|nurse)\b/g, re(/\b(nurs\w*|patient|clinical|caregiver)\b/i)],
  [/\b(bioengineering|biomedical)\b/g, re(/\b(biomedical|bio-?engineer\w*|medical devices?|surgery|surgical|implant\w*)\b/i)],
  [/\b(neuroscience|neurobiology)\b/g, re(/\b(neuro\w*|brain)\b/i)],
  [/\b((micro|molecular |cell |marine )?biology|biological sciences?|life sciences?|biotechnology|biochemistry|genetics)\b/g, re(/\b((micro|neuro)?biolog\w*|biotech\w*|biochem\w*|bioinformatic\w*|bioprocess\w*|biopharma\w*|biostatistic\w*|life sciences?|genom\w*|genetic\w*|immunolog\w*|preclinical|drug discovery|cell (therapy|culture|biology)|proteins?|antibod\w*)\b/i), (title, company) => /(bio(tech\w*|science\w*|pharma\w*|logic\w*|medicine\w*)?|therapeutics|pharma\w*|genetics|genomics)\b/i.test(company) && /\b(research|science|scientist|laboratory|lab)\b/i.test(title) && !/\b(data|software|computer)\b/i.test(title)],
  [/\bchemical\b/g, re(/\b(chemical|chemist\w*|process engineer\w*|electrochem\w*|bioprocess\w*)\b/i)],
  [/\b(chemistry|chemist)\b/g, re(/\b(chemi\w+|electrochem\w*|biochem\w*|formulation|polymers?)\b/i)],
  [/\b(physics|physicist)\b/g, re(/\b(physics|physicist|optic\w*|photonic\w*|quantum|plasma|fusion|lasers?|nuclear)\b/i)],
  [/\b((applied )?math(ematic)?s?|statistics|statistician|actuarial( science)?|actuary)\b/g, re(/\b(math\w*|statist\w*|biostatistic\w*|actuar\w*|quant\w*|data scien\w*|operations research)\b/i)],
  [/\b(civil|structural)\b/g, re(/\b(civil engineer\w*|site\/civil|civil|structural|geotechnical|transportation|construction)\b/i)],
  [/\b(journalism|creative writing|writing|writer|english|publishing|media studies)\b/g, but(/\b(journalis\w*|writer|writing|editor\w*|copywrit\w*|content|communications?|publishing|news\w*)\b/i, /\b(engineer\w*|software|data)\b/i)],
  [/\b(education|teaching|teacher)\b/g, re(/\b(education\w*|teach\w*|tutor\w*|curriculum|instructional)\b/i)],
  [/\b(criminal justice|criminology)\b/g, re(/\b(justice|criminal|public safety|civil rights|investigat(ion|ions|or|ive))\b/i)],
  [/\b(pre-? ?law|law|legal( studies)?|paralegal)\b/g, but(/\b(legal|law|paralegal|attorney|litigation|2l|1l|compliance)\b/i, /\bcontrol law\b/i)],
  [/\b(architecture|urban planning|landscape architecture)\b/g, but(/\b(architect\w*|urban plan\w*|landscape)\b/i, /\b(datapath|cpu|gpu|chip|soc|software|solutions?|systems?|compute\w*|hardware|silicon|memory|network|cloud|data|performance|asic|enterprise|security)\b/i)],
  [/\b(film|video production|cinema|animation|photography)\b/g, but(/\b(film|video|animation|animator|photograph\w*|cinemat\w*|media production)\b/i, /\b(thin films?|engineer\w*|software|data|learning)\b/i)],
  [/\b(fine arts?|studio art|art|illustration)\b/g, but(/\b(art|arts|artist|illustrat\w*|animation|creative)\b/i, /\bengineer\w*\b/i)],
  [/\b(hospitality|event planning|events|tourism)\b/g, but(/\b(hospitality|events?|hotels?|restaurants?|culinary|tourism)\b/i, /\b(engineer\w*|software|data)\b/i)],
  [/\b(agriculture|agronomy|food science|plant science)\b/g, re(/\b(agricultur\w*|agronom\w*|farm\w*|crops?|food scien\w*|plant scien\w*|horticultur\w*)\b/i)],
  [/\b(social work|sociology|human services|non-?profits?|anthropology)\b/g, re(/\b(social (impact|services?|work|justice)|non-?profit|philanthrop\w*|outreach|community (engagement|impact|programs?|relations)|advocacy|human services)\b/i)],
  [/\b(software (engineer(ing|s)?|develop(er|ers|ment))|swe|web develop(er|ment)|app develop(er|ment))\b/g, re(/\b(software|swe|developer|front.?end|back.?end|full.?stack|ios|android)\b/i)],
  [/\b(computer (science|engineering)|comp\.? ?sci|compsci|cs|coding|programming|information technology)\b/g, (t) => inComputerScience(t) || /\binformation technology\b|\bIT\b/.test(t)],
  [/\b(cyber ?security|information security|infosec|cyber)\b/g, re(/\b(security|cyber\w*)\b/i)],
  [/\b(machine learning|artificial intelligence|deep learning|ai ?\/ ?ml|ai|ml)\b/g, re(/\b(machine learning|ml|ai|deep learning)\b/i)],
  [/\b(data (science|scientist|analytics|analysis|analyst|engineering)|analytics)\b/g, re(/\b(data|analytics)\b/i)],
  [/\b(electrical( and (computer|electronics?))? engineer(ing)?|electronics|hardware( engineer(ing)?)?)\b/g, inElectrical],
  [/\b(mechanical( engineer(ing)?)?|manufacturing( engineer(ing)?)?)\b/g, inMechanical],
  [/\b(aerospace|aeronautical|aeronautics|astronautical)( engineer(ing)?)?\b/g, inAerospace],
  [/\b(robotics?|mechatronics)\b/g, re(/\b(robot\w*|mechatronics|controls?|motion planning|autonomous)\b/i)],
  [/\b(accounting|accountancy|accountant)\b/g, re(/\b(accounting|accountant|audit|tax|controller)\b/i)],
  [/\b(quant(itative)?( (finance|trading|research))?)\b/g, (t) => /\b(quant\w*|trading|trader)\b/i.test(t) && !/\bux\b/i.test(t)],
  [/\b(finance|financial|investment banking|banking)\b/g, inFinance],
  [/\b(supply chain|logistics|procurement)\b/g, re(/\b(supply|supplier|logistics|procurement|sourcing)\b/i)],
  [/\b(human resources|hr|recruiting)\b/g, re(/\b(people|recruiting|human resources|hr|employee|talent)\b/i)],
  [/\b(digital marketing|marketing|advertising|public relations|social media)\b/g, inMarketing],
  [/\b(product (manager|management)|pm)\b/g, re(/\b(product manage\w*|program manage\w*)\b/i)],
  [/\b((ux|ui|ui ?\/ ?ux|graphic|product|industrial|interior) )?design(er)?\b/g, inDesign],
  [/\b(business( administration)?)\b/g, inBusiness],
  // Our boards have few of these, so they mostly lead to research programs and Local Scout.
  [/\b(pre-? ?med(ical|icine)?|medical|medicine|healthcare|health care|clinical)\b/g, re(/\b(medical|medicine|clinical|health\w*|\w*patholog\w*|surgery|surgical|patient)\b/i)],
];

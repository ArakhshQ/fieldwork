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
// Longest and most specific first: the words a field uses up are gone before the next one looks.
export const SPOKEN = [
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

// The written guides served by lib/seo.mjs. Plain HTML, our own words. Keep claims checkable: no
// made-up success rates, and describe Internium only as it works today.
// `next` names the links shown at the end (GUIDE_LINKS in seo.mjs). Change `modified` when you edit.
const out = (url, text) => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;
const guide = { article: true, published: '2026-12-07', modified: '2026-12-07' };

export const GUIDES = {
  '/guides/email-a-professor-about-research': {
    ...guide,
    title: 'How to Email a Professor About Research: Templates',
    description: 'What to write when you cold email a professor about a research position: subject lines, a first email, a follow-up and a high school version you can adapt.',
    h1: 'How to email a professor about research',
    lead: 'Short, specific and easy to answer. Here’s what to include, templates to adapt, and what to do when nobody writes back.',
    body: `<h2>What a good email does</h2>
      <p>A professor reading your email wants to know three things: why them, what you can do, and what you want. Answer all three in under 150 words.</p>
      <ol><li><strong>Why them.</strong> Name one paper, project or question from their lab and say what caught your interest. One honest sentence beats a paragraph of praise.</li>
      <li><strong>What you can do.</strong> Your year, your major, and one or two things you’ve done: a course, a skill, a job that shows you turn up.</li>
      <li><strong>What you want.</strong> Ask one clear question, such as whether they have room for an undergraduate next term, and say how many hours a week you have.</li></ol>
      <h2>Subject lines</h2>
      <ul><li>Undergraduate research in your lab, spring 2027</li><li>Question about your work on [topic]</li><li>[Course name] student interested in [topic] research</li></ul>
      <h2>First email</h2>
      <blockquote class="seo-template"><p>Dear Professor [Last name],</p>
      <p>I’m a [year] studying [major] at [school]. I read your paper on [specific topic], and I’ve been wondering about [one real question or detail].</p>
      <p>I’d like to help with research in your group. I’ve finished [relevant course] and know [one skill], and I’m happy to start with whatever is useful, including the routine work.</p>
      <p>Do you expect to have room for an undergraduate this [term]? I have about [number] hours a week. My résumé is attached, and I’d be glad to meet for 15 minutes if that’s easier.</p>
      <p>Thank you,<br />[Name]<br />[Major, year, phone]</p></blockquote>
      <h2>Follow-up, seven to ten days later</h2>
      <blockquote class="seo-template"><p>Dear Professor [Last name],</p><p>I’m following up on my note about undergraduate research in your group. I’m still very interested, especially in [topic]. If you don’t have room this term, is there someone else you’d suggest I contact?</p><p>Thank you,<br />[Name]</p></blockquote>
      <p>One follow-up is enough. Asking who else to contact gives a busy person an easy way to help.</p>
      <h2>If you’re in high school</h2>
      <blockquote class="seo-template"><p>Dear Dr. [Last name],</p><p>I’m a [grade] at [school] in [town]. In [class or project] I worked on [topic], which led me to your research on [specific thing].</p><p>Would you or someone in your lab be open to a short call about how you got into this field? I’d also be grateful to hear of any way a high school student could help this summer, even with simple tasks.</p><p>Thank you,<br />[Name]</p></blockquote>
      <p>Some labs can’t take people under 18 because of safety rules. Asking for a conversation first gets more yeses than asking for a position.</p>
      <h2>Mistakes that get emails deleted</h2>
      <ul><li>The same text sent to thirty people. It shows.</li><li>The wrong name, or “Dear Sir”.</li><li>Copying the abstract back to the person who wrote it.</li><li>Claiming skills you don’t have. You’ll be asked about them.</li><li>Letting AI write it and sending it unread. Use it for a draft, then make every sentence true and yours.</li></ul>
      <h2>If nobody replies</h2>
      <p>Silence usually means a full inbox or a full lab. Write to five or so people whose work you’ve really looked at, then five more. Also try the graduate students and postdocs on the lab’s people page, since they often supervise undergraduates day to day.</p>
      <h2>More from universities</h2>
      <ul><li>${out('https://ursa.grainger.illinois.edu/emailing-professors/', 'University of Illinois: Emailing professors')}</li><li>${out('https://psychology.ucdavis.edu/cold-emailing-guide', 'UC Davis Psychology: Cold emailing guide')}</li><li>${out('https://www.washington.edu/undergradresearch/how-to-reach-out-to-a-mentor', 'University of Washington: How to reach out to a mentor')}</li></ul>`,
    cta: { title: 'Find the right professor first', text: 'Search labs with new grants by topic and distance, free. With Pro, Connect finds researchers who fit you and drafts the first email for you to edit.', href: '/#discover', button: 'Search labs' },
    next: ['research', 'reu', 'noExperience', 'tracker'],
  },

  '/guides/get-undergraduate-research': {
    ...guide,
    title: 'How to Get Undergraduate Research Experience',
    description: 'How to get into a research lab as an undergraduate: where positions come from, how to choose a professor, what to say, and paid summer options like REUs.',
    h1: 'How to get into a research lab as an undergraduate',
    lead: 'Most lab spots for undergraduates are never posted. They go to students who ask. Here’s how to find the right people and make it easy for them to say yes.',
    body: `<h2>Four ways in</h2>
      <ol><li><strong>Ask a professor you know.</strong> Go to office hours and ask what they’re working on. This is the easiest start, even if their topic isn’t your dream one.</li>
      <li><strong>Email a lab.</strong> Choose by question, not by fame. <a href="/guides/email-a-professor-about-research">Templates for the email</a>.</li>
      <li><strong>Use your school’s program.</strong> Many colleges have an undergraduate research office, sometimes called UROP, with a list of projects, course credit or small grants.</li>
      <li><strong>Apply for a summer program.</strong> REU sites pay you to do research at another university, and many want students who haven’t had the chance before. <a href="/reu-programs">REU programs by state and field</a>.</li></ol>
      <h2>How to choose a lab</h2>
      <ul><li>Read the titles of their last five papers. If none makes you curious, move on.</li><li>Look at the people page. Undergraduates listed there mean they take them.</li><li>A lab with a new grant often needs more hands.</li><li>Newer professors tend to have more time for you. Larger labs have more graduate students to learn from.</li></ul>
      <h2>What to ask before you say yes</h2>
      <ul><li>Who will I work with day to day?</li><li>What would my first month look like?</li><li>How many hours, and what happens during exams?</li><li>Is it paid, for credit, or volunteer, and can that change later?</li></ul>
      <h2>When to start</h2>
      <p>Ask four to six weeks before a term begins. For a paid summer program, start in November or December, since most deadlines fall between January and March. Starting in your first year is fine, and so is starting as a junior.</p>
      <h2>No research experience yet?</h2>
      <p>That’s the normal starting point. Labs look for people who are reliable, careful and curious. A steady job, a class project you can explain, or a weekend spent learning a tool the lab uses all count. Offer to begin with the routine work, then ask questions about it.</p>`,
    cta: { title: 'See labs and programs near you', text: 'Search research programs and newly funded labs by topic and distance. It’s free, and every result shows where it came from.', href: '/#discover', button: 'Search research' },
    next: ['email', 'reu', 'premed', 'noExperience'],
  },

  '/guides/get-an-internship-with-no-experience': {
    ...guide,
    title: 'How to Get an Internship With No Experience',
    description: 'A realistic plan for college freshmen, sophomores and anyone with an empty résumé: what counts as experience, where to apply first, and what to say.',
    h1: 'How to get an internship with no experience',
    lead: 'Everyone’s first internship comes before they have internship experience. This is a plan for first-years, sophomores and anyone starting from an empty résumé.',
    body: `<h2>You have more than you think</h2>
      <p>Employers hiring interns look for signs that you finish things and learn quickly. These count:</p>
      <ul><li>A part-time job. Showing up, handling customers and being trusted with money are real skills.</li><li>A class project you can explain in two minutes.</li><li>Something you run: a club, a team, a family business, a channel.</li><li>Something you made, however small, that people can look at.</li></ul>
      <h2>Make one thing this month</h2>
      <p>Pick a small project close to the work you want and finish it. A one-page analysis of a local business, a simple app, a redesigned flyer for a campus group, a spreadsheet that saves someone an hour. One finished thing gives you a story for every application and interview.</p>
      <h2>Apply where beginners get hired</h2>
      <ol><li><strong>On campus.</strong> Labs, the library, IT, athletics and communications offices hire students with no background. This is the fastest first line on a résumé.</li>
      <li><strong>Small local places.</strong> They rarely post, and they answer emails. <a href="/internships-near-me">How to find and ask them</a>.</li>
      <li><strong>Programs for first- and second-year students.</strong> Some large companies run them. Search the company’s student page for “first-year”, “sophomore” or “explore”.</li>
      <li><strong>Paid summer research.</strong> Many REU sites want students new to research. <a href="/reu-programs">See the list</a>.</li>
      <li><strong>Open postings.</strong> <a href="/summer-internships">Summer internships open now</a>. If you meet about half of the list and can explain how you’d learn the rest, apply.</li></ol>
      <h2>A résumé with no internships on it</h2>
      <ul><li>One page. Education first, then projects, then work.</li><li>Start each line with what you did and end with what came of it. “Trained four new cashiers, who all stayed the season” is a strong line.</li><li>Use words from the posting where they’re true.</li><li>Skip the objective statement and the skill bars.</li></ul>
      <h2>What to write when they ask about experience</h2>
      <blockquote class="seo-template"><p>I haven’t had an internship yet. The closest thing I’ve done is [project or job], where I [what you did] and [what happened]. It taught me [skill from the posting], and I’d like to use it on [something this team does].</p></blockquote>
      <h2>A weekly routine that works</h2>
      <p>Five careful applications and three direct emails a week, written down so you know when to follow up. Most will go nowhere, which is normal. What you control is how many good tries you make and whether each is better than the last. <a href="/internship-application-tracker">Use a tracker</a>.</p>`,
    cta: { title: 'Start with what’s near you', text: 'Tell Local Scout what you’d like to do and where. You get 4 free searches a month with an account.', button: 'Scout my city' },
    next: ['nearMe', 'internships', 'research', 'tracker'],
  },

  '/internship-application-tracker': {
    ...guide,
    modified: '2026-12-17',
    title: 'Internship Tracker Template: Free Excel and Google Sheets',
    description: 'A free internship tracker template for Excel and Google Sheets: applications, deadlines, status, contacts and follow-ups, plus an hours log. Or track them in Internium, free.',
    h1: 'Free internship tracker template for Excel and Google Sheets',
    lead: 'Once you’re past five applications, memory stops working. Download the spreadsheet, or let the tracker in Internium do the remembering. Both are free, and neither asks for an email.',
    body: `<div class="seo-template"><h2>Download the template</h2>
      <p>One workbook with two sheets. <strong>Applications</strong> has a column for everything worth writing down, a status menu in each row, filters, and two example rows to delete. <strong>Hours log</strong> adds up the hours you work, for internships that need them signed off or counted for credit.</p>
      <p class="seo-actions"><a class="button" href="/internship-tracker.xlsx" download>Excel template (.xlsx)</a><a class="button ghost" href="/internship-tracker.csv" download>Plain CSV</a></p>
      <ol><li><strong>Excel or Numbers:</strong> open the .xlsx file and save your own copy.</li><li><strong>Google Sheets:</strong> open a blank sheet, then File → Import → Upload, choose the .xlsx file, and pick “Replace spreadsheet”.</li><li><strong>Anything else:</strong> the CSV has the same application columns and opens everywhere.</li></ol></div>
      <h2>What the template tracks</h2>
      <div class="seo-table-wrap"><table class="seo-table"><thead><tr><th>Column</th><th>Why it matters</th></tr></thead><tbody>
      <tr><td>Organization, role, link</td><td>Postings vanish. Save the description too, because you’ll need it for the interview.</td></tr>
      <tr><td>Location</td><td>For housing, travel and whether you can really get there.</td></tr>
      <tr><td>Deadline</td><td>Sort by this every Sunday.</td></tr>
      <tr><td>Status</td><td>Saved, Preparing, Applied, Interview, Offer or Closed, picked from a menu so the filter works.</td></tr>
      <tr><td>Date applied, follow up on</td><td>For a person you emailed, set the follow-up for seven to ten days later.</td></tr>
      <tr><td>Contact</td><td>The person who answered, so you can write to them instead of a form.</td></tr>
      <tr><td>Version sent</td><td>Which résumé and letter went out. You’ll be asked about them.</td></tr>
      <tr><td>Notes</td><td>What they said, what you promised, and anything to bring up next time.</td></tr></tbody></table></div>
      <h2>A weekly routine that keeps it useful</h2>
      <ol><li><strong>Sunday:</strong> sort by deadline, pick the week’s five applications, and check the “follow up on” column for anyone due an email.</li><li><strong>When you apply:</strong> change the status, fill in the date and the version you sent, and paste the posting’s text into Notes.</li><li><strong>When someone replies:</strong> put their name in Contact. That row is now worth more than ten cold ones.</li></ol>
      <h2>Tracking internship hours</h2>
      <p>If your internship counts for credit, a scholarship or a licence, someone will ask for your hours. Log them the same day on the Hours log sheet: the date, start and end, what you worked on in one line, and your supervisor’s name. Ask your supervisor to sign off weekly, not at the end, when nobody remembers.</p>
      <h2>Or let the tracker do the remembering</h2>
      <ul><li>Save an opportunity in Internium and it becomes an application with its own steps, from how to apply to following up.</li><li>Dates show on your home screen and can be added to your calendar.</li><li>It works without an account in one browser. Sign in, also free, to have it on every device.</li><li>With Pro, the AI drafts the résumé points, letter and emails for each application and reads the form with you. <a href="/pricing">See what Pro includes</a>.</li></ul>`,
    cta: { title: 'Track your first application', text: 'Find something worth applying to and save it. Searching, saving and tracking are free.', href: '/#applications', button: 'Open the tracker' },
    next: ['internships', 'reu', 'noExperience', 'email'],
  },

  '/ai-internship-finder': {
    ...guide,
    title: 'AI Internship Finder: Search and Apply With AI',
    description: 'Internium’s AI finds internships near you and helps you apply: it reads the listing, drafts answers and tailors your résumé. You check and submit. Free to search.',
    h1: 'An AI internship finder that leaves you in charge',
    lead: 'Tell Internium what you want and where. It searches, shows you where each result came from, and helps with the application. You decide what gets sent.',
    body: `<h2>What it does</h2>
      <ol><li><strong>Finds.</strong> Search a nationwide list of internships and research programs in seconds, or send Local Scout through the websites of hospitals, labs, companies and city offices near you.</li>
      <li><strong>Reads.</strong> With Pro, it opens the listing and tells you whether you seem to qualify, the deadline, what they’re looking for and how to apply.</li>
      <li><strong>Drafts.</strong> With Pro, it prepares answers for the application form, tailors your résumé to the listing, and writes the email or cover letter from your real background.</li>
      <li><strong>Remembers.</strong> Deadlines, follow-ups and what you sent stay in one place.</li></ol>
      <h2>Can AI apply to internships for me?</h2>
      <p>Some tools promise to send hundreds of applications while you sleep. We chose not to build that. Mass applications are generic, they can contain answers that aren’t true, and it’s your name on them. Internium does the slow parts, then you read it, fix it and press submit.</p>
      <h2>What AI gets wrong</h2>
      <ul><li><strong>Listings change.</strong> A role can close an hour after we check it. Always open the official page.</li><li><strong>It can misread a requirement.</strong> Check graduation year, citizenship and location yourself.</li><li><strong>Drafts need you.</strong> Add the detail only you know. That’s the part people remember.</li></ul>
      <h2>Free and Pro</h2>
      <div class="seo-table-wrap"><table class="seo-table"><thead><tr><th></th><th>Free</th><th>Pro</th></tr></thead><tbody>
      <tr><td>Search internships and research</td><td>Yes</td><td>Yes</td></tr><tr><td>Local Scout</td><td>4 a month with an account</td><td>Weekly allowance, ranked by fit</td></tr><tr><td>Track applications</td><td>Yes</td><td>Yes</td></tr><tr><td>Reads listings, drafts answers, tailors your résumé</td><td>No</td><td>Yes</td></tr></tbody></table></div>
      <p><a href="/pricing">See pricing</a></p>`,
    cta: { title: 'Try a search', text: 'No card needed. See what’s near you first.', button: 'Find internships' },
    next: ['internships', 'nearMe', 'reu', 'tracker'],
  },
};

// The starter question bank: 5 per level for each role, as [topic, question, hint].
// A hint nudges without giving the answer, and is 120 characters at most.
// Run `npm run seed` after adding questions. Role names must match utils/roles.js.
export const STARTER_QUESTIONS = {
  'Backend developer': {
    easy: [
      ['HTTP', 'What is the difference between GET and POST requests, and when would you use each?', 'Think about which one should change data on the server.'],
      ['Databases', 'What is a primary key, and why does a table need one?', 'How would you point to exactly one row?'],
      ['APIs', 'What do the HTTP status codes 200, 404 and 500 tell the client?', 'Look at the first digit of each code.'],
      ['Security', 'Why should passwords be hashed instead of stored as plain text?', 'Imagine someone steals a copy of the database.'],
      ['SQL', 'What is the difference between an INNER JOIN and a LEFT JOIN?', 'What happens to rows that have no match?'],
    ],
    medium: [
      ['Databases', 'How does a database index speed up a query, and what does it cost you?', 'Compare finding a word in a book with and without the index pages.'],
      ['Caching', 'A product page is slow because it runs the same heavy query each time. How would you add caching, and how would you keep it correct?', 'What should happen to the cached copy when the product changes?'],
      ['Authentication', 'Compare server-side sessions with JWTs. What are the trade-offs?', 'Think about how each one handles logging a user out.'],
      ['Transactions', 'What is a database transaction, and can you give an example where leaving it out would cause a bug?', 'Picture moving money between two accounts.'],
      ['Performance', 'What is the N+1 query problem, and how would you find and fix it?', 'Count the queries needed to show 50 posts with their authors.'],
    ],
    hard: [
      ['System design', 'Design a rate limiter for an API that runs on several servers. Where do you keep the counts, and what happens if that store fails?', 'Every server must see the same counter.'],
      ['Concurrency', 'Two users try to book the last seat at the same moment. How do you guarantee only one of them succeeds?', 'Can one database statement both check and update?'],
      ['Messaging', 'A worker takes payment jobs from a queue that may deliver a job twice. How do you avoid charging a customer twice?', 'What if every payment carried its own unique key?'],
      ['Scaling', 'Your main database is close to its limits. Which steps would you take, in what order, before you consider sharding?', 'Begin with the cheapest fixes, such as queries and reads.'],
      ['Reliability', 'A service you depend on becomes very slow, and your own API starts failing too. Why does that happen, and how do you prevent it?', 'What are your request handlers doing while they wait?'],
    ],
  },
  'Frontend developer': {
    easy: [
      ['HTML', 'What is semantic HTML, and why is a button element better than a clickable div?', 'Try using the page with only a keyboard.'],
      ['CSS', 'Explain the CSS box model.', 'Name the layers from the content outwards.'],
      ['JavaScript', 'What is the difference between let, const and var?', 'Compare where each can be seen and whether it can be reassigned.'],
      ['CSS', 'When would you use Flexbox and when would you use Grid?', 'One direction or two?'],
      ['React', 'What is the difference between props and state in React?', 'Which one does a component own?'],
    ],
    medium: [
      ['JavaScript', 'What is a closure in JavaScript? Give a practical use for one.', 'What can an inner function still see after the outer one returns?'],
      ['React', 'When does a React component re-render, and how can you avoid unnecessary re-renders?', 'Think about what changes above the component.'],
      ['JavaScript', 'Explain how the event loop handles a promise and a setTimeout with a delay of 0. Which runs first?', 'There are two queues, and one has priority.'],
      ['Performance', 'A page takes 8 seconds to become usable on a phone. How would you find the cause and improve it?', 'Measure first: what is downloaded, and what blocks the page?'],
      ['Accessibility', 'How would you build a pop-up dialog that works for keyboard and screen reader users?', 'Where should focus go when it opens, and when it closes?'],
    ],
    hard: [
      ['Architecture', 'How would you design the state of a large React application? What belongs in local state, shared state and server cache?', 'Ask who owns each piece of data and who else needs it.'],
      ['Security', 'What is cross-site scripting, and how do you protect a frontend that shows content written by users?', 'What happens if a comment contains a script tag?'],
      ['Rendering', 'Compare client-side rendering, server-side rendering and static generation. How would you choose for an online shop?', 'Different pages in the shop have different needs.'],
      ['Performance', 'You must show a list of 50,000 rows that can be searched and scrolled smoothly. How do you build it?', 'How many rows can the user see at once?'],
      ['System design', 'Design an autocomplete search box. How do you handle fast typing, slow networks and replies that arrive out of order?', 'The reply for "re" could arrive after the reply for "react".'],
    ],
  },
  'Full-stack developer': {
    easy: [
      ['Web basics', 'What happens between typing a web address in the browser and seeing the page?', 'Start with how the name becomes an address.'],
      ['APIs', 'What is a REST API, and how does a frontend use one?', 'Think about resources, URLs and HTTP methods.'],
      ['Databases', 'When would you choose a relational database over a document database?', 'How connected is the data, and how strict are its rules?'],
      ['JavaScript', 'What does async/await do, and how do you handle an error in it?', 'What does the function return while it waits?'],
      ['Git', 'What is a merge conflict, and how do you resolve one?', 'Two people changed the same lines.'],
    ],
    medium: [
      ['Security', 'What is CORS, and why does a request work in Postman but fail in the browser?', 'Who enforces the rule?'],
      ['Authentication', 'Walk through a login flow from the form to a protected page. Where would you keep the token, and why?', 'Can a script on the page read the place you chose?'],
      ['Validation', 'Why must you validate input on the server even if the frontend already checks it?', 'Does every request come from your page?'],
      ['APIs', 'How would you add pagination to an endpoint that returns thousands of orders, and show it in the interface?', 'What happens to page numbers when new orders arrive?'],
      ['Debugging', 'A user says a form "does nothing" when submitted. How do you find out whether the bug is in the frontend, the API or the database?', 'Follow the request step by step, starting in the browser.'],
    ],
    hard: [
      ['System design', 'Design a URL shortener from the interface to the database. How do you create short codes and handle many redirects?', 'Reads will far outnumber writes.'],
      ['Real time', 'Design a chat feature for a web app. How do messages reach other users, and what happens when someone goes offline?', 'Compare polling with a connection that stays open.'],
      ['File uploads', 'Design a safe way for users to upload profile photos of up to 10 MB. Which parts of the system handle what?', 'Must the file pass through your API server at all?'],
      ['Consistency', 'A user clicks Pay twice on a slow connection. How do the frontend, API and database together prevent a double order?', 'Disabling the button is not enough.'],
      ['Deployment', 'How would you release a change that renames a database column without any downtime?', 'Old and new code will run at the same time for a while.'],
    ],
  },
  'DevOps engineer': {
    easy: [
      ['Containers', 'What is the difference between a container and a virtual machine?', 'What does each one share with the host?'],
      ['CI/CD', 'What do continuous integration and continuous delivery mean?', 'One is about merging code, the other about releasing it.'],
      ['Linux', 'A Linux server is running slowly. Which commands would you run first, and what would they tell you?', 'Check CPU, memory, disk and processes.'],
      ['Docker', 'What is the difference between a Docker image and a Docker container?', 'One is a template.'],
      ['Networking', 'What does DNS do, and what happens if a DNS record is wrong?', 'People use names, machines use numbers.'],
    ],
    medium: [
      ['Kubernetes', 'What do a Pod, a Deployment and a Service each do in Kubernetes?', 'One runs, one keeps the right number running, one gives a stable address.'],
      ['Infrastructure as code', 'What is Terraform state, and why should a team not keep it on one laptop?', 'How does Terraform know what already exists?'],
      ['Deployment', 'Compare rolling, blue-green and canary deployments. When would you use each?', 'How many users see the new version first?'],
      ['Monitoring', 'Which metrics would you watch for a web service, and what makes a good alert?', 'Would you want to be woken up for it?'],
      ['Security', 'How should a CI/CD pipeline handle secrets such as API keys?', 'Where could a key leak: code, logs or image layers?'],
    ],
    hard: [
      ['Troubleshooting', 'A Kubernetes pod keeps restarting with CrashLoopBackOff. Explain step by step how you find the cause.', 'Look at events, the previous logs and the exit code.'],
      ['Reliability', 'Explain SLIs, SLOs and error budgets. How would they change how often a team releases?', 'What should happen when the budget is used up?'],
      ['System design', 'Design a deployment for a web app that must survive the loss of a whole data centre. What do you do about the database?', 'Stateless parts are easy. Where does the data live?'],
      ['Incident response', 'Right after a release, errors rise to 20%. What do you do in the first 15 minutes, and afterwards?', 'Fix the users first, or find the cause first?'],
      ['Cost', 'The cloud bill doubled in a month with no growth in traffic. How do you investigate and bring it down?', 'Group the costs by service, then by tag, and compare the months.'],
    ],
  },
  'AI engineer': {
    easy: [
      ['LLM basics', 'What is a token in a large language model, and why does the number of tokens matter?', 'Think about cost and how much the model can read.'],
      ['Prompting', 'What is the difference between zero-shot and few-shot prompting?', 'Do you show the model any examples?'],
      ['LLM basics', 'What is a hallucination in a language model, and why does it happen?', 'Is the model looking up facts or predicting text?'],
      ['Embeddings', 'What is an embedding, and what can you use it for?', 'How could you measure whether two sentences mean the same?'],
      ['LLM basics', 'What does the temperature setting change in a language model?', 'Compare writing a poem with extracting a date.'],
    ],
    medium: [
      ['RAG', 'Explain how retrieval-augmented generation works, and when you would use it instead of fine-tuning.', 'Does the model need new facts or a new style?'],
      ['RAG', 'How would you split long documents into chunks for a search system, and what goes wrong if chunks are too large or too small?', 'Think about what one search result has to contain.'],
      ['Structured output', 'Your application needs valid JSON from a language model every time. How do you make that reliable?', 'What do you do when a reply does not match the schema?'],
      ['Evaluation', 'How would you test whether a new prompt is better than the old one before releasing it?', 'You need fixed examples with known good answers.'],
      ['Agents', 'What is function calling, or tool use, and who actually runs the function?', 'What does the model return, and what does your code do?'],
    ],
    hard: [
      ['Security', 'What is prompt injection, and how do you limit the damage in an assistant that reads emails and can send replies?', 'Asking the model to refuse is not enough. What can it do?'],
      ['System design', 'Design a question-answering system over 100,000 company documents with different access rights for each employee.', 'Filter before the model sees the text, or after?'],
      ['Evaluation', 'You use one language model to grade the answers of another. What can go wrong, and how do you check that the grades are fair?', 'Compare its grades with human grades. Which biases may appear?'],
      ['Cost and latency', 'Your AI feature is too slow and too expensive. Which options do you have, and how do you make sure quality does not drop?', 'Consider model size, prompt length, caching and streaming.'],
      ['Fine-tuning', 'How does LoRA make fine-tuning cheaper, and how would you decide whether fine-tuning is worth doing at all?', 'Which weights change, and which stay frozen?'],
    ],
  },
  'Data analyst': {
    easy: [
      ['SQL', 'What is the difference between WHERE and HAVING in SQL?', 'One of them works after grouping.'],
      ['Statistics', 'What is the difference between the mean and the median, and when is the median better?', 'Add one billionaire to a list of salaries.'],
      ['Visualisation', 'When would you use a line chart, a bar chart and a scatter plot?', 'Time, categories or a relationship?'],
      ['Data cleaning', 'You receive a spreadsheet with missing values and duplicates. What do you do before analysing it?', 'First ask why a value is missing.'],
      ['Spreadsheets', 'What is a pivot table, and what question could you answer with one?', 'Imagine total sales by region and month.'],
    ],
    medium: [
      ['SQL', 'How would you find the top 3 products by sales in each category using SQL?', 'A window function can number rows inside each group.'],
      ['Metrics', 'Sales dropped 15% last week. How would you investigate the reason?', 'Rule out a data problem, then split the number into parts.'],
      ['Statistics', 'What is the difference between correlation and causation? Give an example where they are confused.', 'Ice cream sales and drowning accidents rise together.'],
      ['Dashboards', 'A manager asks for a dashboard with 25 charts. How do you decide what to include?', 'Which decision should the dashboard support?'],
      ['A/B testing', 'How would you explain a p-value to a manager with no statistics background?', 'How surprising would this result be if nothing had changed?'],
    ],
    hard: [
      ['A/B testing', 'An A/B test shows a 2% improvement after three days. Would you stop the test? Explain your reasoning.', 'Think about sample size, weekdays and checking too early.'],
      ['SQL', 'How would you calculate monthly retention by sign-up cohort from a table of user events?', 'Find each user\'s first month, then count who returns later.'],
      ['Metrics', 'How would you define and measure success for a new "save for later" feature in a shopping app?', 'Include one metric that warns you about harm.'],
      ['Statistics', 'What is Simpson\'s paradox, and how could it lead a business to a wrong decision?', 'A trend can reverse when groups are combined.'],
      ['Communication', 'Your analysis shows that a project the director supports is losing money. How do you present it?', 'Lead with evidence, uncertainty and options.'],
    ],
  },
  'Data scientist / ML engineer': {
    easy: [
      ['ML basics', 'What is the difference between supervised and unsupervised learning? Give an example of each.', 'Do you have the right answers for the training data?'],
      ['ML basics', 'What is overfitting, and how can you tell that it is happening?', 'Compare results on training data and new data.'],
      ['Evaluation', 'Why do we split data into training, validation and test sets?', 'Which set should you look at only once?'],
      ['Statistics', 'What does standard deviation tell you about a dataset?', 'Two classes can have the same average mark.'],
      ['ML basics', 'What is the difference between classification and regression?', 'A label or a number?'],
    ],
    medium: [
      ['Evaluation', 'Only 1% of transactions are fraud. Why is accuracy a poor metric here, and what would you use instead?', 'What accuracy do you get by always saying "not fraud"?'],
      ['ML theory', 'Explain the bias-variance trade-off.', 'Compare a very simple model with a very flexible one.'],
      ['Models', 'How does a random forest work, and why is it often better than a single decision tree?', 'What do you gain by averaging many different trees?'],
      ['Feature engineering', 'What is data leakage, and how can it enter a project without anyone noticing?', 'Would this value be known at prediction time?'],
      ['Regularisation', 'What do L1 and L2 regularisation do, and how do their effects differ?', 'One of them can push weights to exactly zero.'],
    ],
    hard: [
      ['MLOps', 'A model that worked well at launch is slowly getting worse. How do you detect this, find the cause and respond?', 'Has the input changed, or its link to the target?'],
      ['System design', 'Design a recommendation system for a video app. How do you handle new users and new videos?', 'Split it into finding candidates and ranking them.'],
      ['Deep learning', 'Explain how attention works in a transformer, and why it replaced recurrent networks for most language tasks.', 'Queries, keys and values. Which part can run in parallel?'],
      ['Experimentation', 'Your model is better offline but shows no improvement in the live A/B test. What could explain this?', 'Does the offline metric measure what users care about?'],
      ['Causality', 'How would you estimate the effect of a discount on sales when you cannot run a controlled experiment?', 'Find a fair comparison group. What else differs?'],
    ],
  },
  'Mobile app developer': {
    easy: [
      ['Mobile basics', 'What is the difference between a native app and a cross-platform app? What are the trade-offs?', 'Think about code sharing, speed and device features.'],
      ['App lifecycle', 'What happens to your app when a phone call arrives, and what should you save?', 'The app moves to the background and may be closed.'],
      ['Storage', 'Which options do you have for storing data on a phone, and when would you use each?', 'Small settings, structured data or secrets?'],
      ['UI', 'How do you make a screen look right on both a small phone and a large tablet?', 'Avoid fixed sizes.'],
      ['Permissions', 'When and how should an app ask for permission to use the camera?', 'What does the user need to understand first?'],
    ],
    medium: [
      ['Architecture', 'Explain the MVVM pattern. How does it make a mobile app easier to test?', 'Which part knows nothing about the screen?'],
      ['Performance', 'A list of images scrolls with visible stutter. How do you find the cause and fix it?', 'What work is happening on the main thread?'],
      ['Networking', 'How should an app behave when the network is slow or disappears in the middle of a request?', 'Think about timeouts, retries and what the user sees.'],
      ['Concurrency', 'Why must you not do network calls on the main thread, and how do you move work away from it?', 'What else is that thread responsible for?'],
      ['Notifications', 'How do push notifications travel from your server to a user\'s phone?', 'Your server does not contact the phone directly.'],
    ],
    hard: [
      ['Offline first', 'Design a notes app that works offline and syncs across devices. How do you handle two edits to the same note?', 'What do you store for each change besides the text?'],
      ['Security', 'How would you protect login tokens and sensitive data in a mobile app, even on a lost or rooted phone?', 'Use the platform\'s secure storage, and limit what a token can do.'],
      ['Performance', 'Your app uses more and more memory until it crashes. How do you find a memory leak, and what often causes one?', 'What could still hold a reference to a closed screen?'],
      ['Releases', 'A serious crash reaches users in a new release. What do you do, and how do you prevent a repeat?', 'You cannot force everyone to update at once.'],
      ['System design', 'Design the image feed of a social app: loading, caching, endless scrolling and low battery use.', 'Which images do you load, at what size, and when?'],
    ],
  },
};

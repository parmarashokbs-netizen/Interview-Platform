// Each keyword is one skill. "a|b" lists different ways to write the same skill.
const ROLES = [
  {
    name: 'Backend developer',
    match: /^back ?end( (web )?(developer|engineer))?$/,
    keywords: [
      'Node.js|NodeJS|Express', 'Java|Spring Boot', 'Python|Django|Flask|FastAPI', 'Golang|C#|.NET|PHP|Laravel|Ruby on Rails',
      'SQL', 'PostgreSQL|Postgres|MySQL|Oracle|SQL Server', 'MongoDB|NoSQL|DynamoDB|Cassandra', 'Redis|Memcached|caching',
      'REST API|REST APIs|RESTful', 'GraphQL|gRPC', 'authentication|OAuth|JWT', 'microservices|microservice', 'Kafka|RabbitMQ|SQS|message queue',
      'Docker|Kubernetes', 'AWS|Azure|GCP|Google Cloud', 'CI/CD|GitHub Actions|Jenkins', 'Git|GitHub|GitLab',
      'unit testing|unit tests|Jest|JUnit|PyTest|integration testing', 'system design|scalability|scalable', 'Linux|Nginx',
    ],
  },
  {
    name: 'Frontend developer',
    match: /^front ?end( (web )?(developer|engineer))?$/,
    keywords: [
      'HTML|HTML5', 'CSS|CSS3', 'JavaScript|ES6', 'TypeScript', 'React|React.js|ReactJS', 'Next.js|NextJS|Nuxt', 'Angular|Vue|Vue.js|Svelte',
      'Redux|Zustand|state management', 'Tailwind|Tailwind CSS|Bootstrap|Material UI', 'Sass|SCSS|styled-components', 'responsive|responsive design',
      'accessibility|WCAG|ARIA', 'REST API|REST APIs|RESTful|GraphQL|API integration', 'Webpack|Vite|Babel', 'Jest|Cypress|Playwright|Testing Library',
      'web performance|Lighthouse|Core Web Vitals|lazy loading', 'Figma|UI/UX', 'Git|GitHub|GitLab', 'cross-browser|browser compatibility', 'SEO|PWA',
    ],
  },
  {
    name: 'Full-stack developer',
    match: /^(full ?stack|mern stack|mean stack)( (web )?(developer|engineer))?$/,
    keywords: [
      'HTML|HTML5', 'CSS|CSS3|Tailwind|Bootstrap', 'JavaScript|ES6', 'TypeScript', 'React|React.js|ReactJS|Angular|Vue', 'Next.js|NextJS|Redux',
      'Node.js|NodeJS|Express', 'Java|Spring Boot|Python|Django|Flask|PHP|Laravel', 'SQL|PostgreSQL|Postgres|MySQL', 'MongoDB|NoSQL|Firebase',
      'Redis|caching', 'REST API|REST APIs|RESTful|GraphQL', 'authentication|OAuth|JWT', 'Docker|Kubernetes', 'AWS|Azure|GCP|Google Cloud|Vercel|Netlify',
      'CI/CD|GitHub Actions|Jenkins', 'Git|GitHub|GitLab', 'Jest|Cypress|unit testing|unit tests', 'responsive|responsive design', 'WebSocket|WebSockets|Socket.io',
    ],
  },
  {
    name: 'DevOps engineer',
    match: /^(dev ?ops|site reliability|sre|cloud|platform)( (developer|engineer))?$/,
    keywords: [
      'Linux|Unix', 'Docker|containers|containerization', 'Kubernetes|K8s|EKS|AKS|GKE', 'Helm|Argo CD|ArgoCD|GitOps', 'CI/CD', 'Jenkins|GitHub Actions|GitLab CI|CircleCI',
      'Terraform|CloudFormation|Pulumi|infrastructure as code', 'Ansible|Chef|Puppet', 'AWS|EC2', 'Azure|GCP|Google Cloud', 'Bash|shell scripting|shell script',
      'Python|Golang', 'Prometheus|Grafana|Datadog', 'ELK|Elasticsearch|Splunk|Loki|logging', 'networking|DNS|TCP/IP|VPC', 'Nginx|Apache|load balancing|load balancer',
      'Git|GitHub|GitLab', 'IAM|secrets management|Vault|DevSecOps', 'monitoring|alerting|observability', 'incident response|on-call|SLO|high availability',
    ],
  },
  {
    name: 'AI engineer',
    match: /^(ai|artificial intelligence|gen ?ai|generative ai|llm)( (developer|engineer))?$/,
    keywords: [
      'Python', 'PyTorch|TensorFlow|Keras|JAX', 'LLM|LLMs|large language model|large language models', 'OpenAI|GPT|Gemini|Claude|Llama', 'prompt engineering|prompt design',
      'RAG|retrieval-augmented generation|retrieval augmented generation', 'embeddings|vector database|Pinecone|FAISS|Chroma|pgvector', 'LangChain|LlamaIndex|LangGraph',
      'fine-tuning|fine-tuned|LoRA', 'Hugging Face|HuggingFace|Transformers', 'NLP|natural language processing', 'computer vision|OpenCV|YOLO', 'deep learning|neural networks|neural network',
      'machine learning|scikit-learn', 'AI agents|agentic|function calling|MCP', 'model evaluation|evaluation|evals', 'FastAPI|Flask|REST API', 'Docker|Kubernetes', 'AWS|Azure|GCP|Vertex AI|SageMaker', 'Git|GitHub|MLOps',
    ],
  },
  {
    name: 'Data analyst',
    match: /^(data|business|bi|business intelligence|product) analyst$/,
    keywords: [
      'SQL', 'Excel|Google Sheets|spreadsheets', 'pivot tables|VLOOKUP|XLOOKUP|Power Query', 'Python', 'pandas|NumPy', 'R programming|RStudio|ggplot2', 'Tableau', 'Power BI|DAX', 'Looker|Looker Studio|Metabase|Qlik',
      'dashboards|dashboard', 'data visualization|data visualisation|Matplotlib|Seaborn', 'statistics|statistical analysis|regression', 'A/B testing|hypothesis testing', 'data cleaning|data wrangling',
      'ETL|data pipeline|data pipelines', 'KPI|KPIs|metrics', 'BigQuery|Snowflake|Redshift|data warehouse', 'reporting|reports', 'stakeholder|stakeholders|business requirements', 'forecasting|trend analysis|cohort analysis',
    ],
  },
  {
    name: 'Data scientist / ML engineer',
    match: /^(data scientist|(ml|machine learning) (developer|engineer|scientist)|data scientist ml engineer)$/,
    keywords: [
      'Python', 'R programming|RStudio|Julia|Scala', 'SQL', 'pandas|NumPy', 'scikit-learn|sklearn', 'PyTorch|TensorFlow|Keras', 'XGBoost|LightGBM|random forest|gradient boosting', 'machine learning', 'deep learning|neural networks|neural network',
      'statistics|probability|Bayesian', 'feature engineering|feature selection', 'regression|classification|clustering', 'NLP|natural language processing|computer vision', 'time series|forecasting|recommendation system|recommender',
      'A/B testing|hypothesis testing|experimentation', 'data visualization|data visualisation|Matplotlib|Seaborn|Tableau', 'Spark|PySpark|Hadoop|Airflow', 'MLflow|MLOps|model deployment|model monitoring', 'AWS|Azure|GCP|SageMaker|Vertex AI', 'Docker|Git|GitHub',
    ],
  },
  {
    name: 'Mobile app developer',
    match: /^((mobile( app)?|android|ios|flutter|react native)( (developer|engineer))?|app (developer|engineer))$/,
    keywords: [
      'Android|Android SDK', 'iOS', 'Kotlin', 'Java', 'Swift|SwiftUI', 'Objective-C|UIKit', 'Flutter|Dart', 'React Native|Expo', 'Jetpack Compose|XML layouts', 'MVVM|MVI|clean architecture',
      'REST API|REST APIs|RESTful|Retrofit|GraphQL', 'Firebase|push notifications|FCM', 'SQLite|Core Data|Realm|offline', 'Coroutines|RxJava|async/await', 'Hilt|Dagger|Koin|dependency injection', 'Google Play|Play Store|App Store|TestFlight',
      'Android Studio|Xcode', 'JUnit|Espresso|XCTest|unit testing|unit tests', 'Git|GitHub|GitLab', 'app performance|crash reporting|Crashlytics|memory leaks',
    ],
  },
];

export const ROLE_NAMES = ROLES.map((role) => role.name);

/** Finds the keyword list for a role a student typed, such as "Back-End Engineer". */
export function findRole(typed) {
  const plain = typed.toLowerCase().replace(/[^a-z]+/g, ' ').trim().replace(/^(junior|senior|sr|jr|intern|associate|lead) /, '');
  return ROLES.find((role) => role.match.test(plain));
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/ /g, '\\s+');

/** Splits a role's keywords into those the text mentions and those it does not. */
export function matchKeywords(role, text) {
  const found = [];
  const missing = [];
  for (const keyword of role.keywords) {
    const spellings = keyword.split('|');
    // Whole words only: "Java" must not match "JavaScript". \b would fail on "C#" and ".NET".
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${spellings.map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
    (pattern.test(text) ? found : missing).push(spellings[0]);
  }
  return { found, missing };
}

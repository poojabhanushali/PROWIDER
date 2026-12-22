# Prowider

Prowider is a lead generation and distribution platform that collects customer enquiries and assigns them to suitable service providers based on predefined allocation rules.

The application includes customer enquiry submission, provider dashboards, automatic lead allocation, quota management and payment workflow testing.

## Run Locally

### Requirements

- Node.js
- npm
- PostgreSQL

### Installation

**1. Clone the repository**

```bash
git clone <your-repository-url>
cd Prowider
```

**2. Install dependencies**

```bash
npm install
```

**3. Configure environment variables**

Create a `.env.local` file in the project root and add the required configuration.

```env
GEMINI_API_KEY=your_gemini_api_key
DATABASE_URL=your_postgresql_connection_string
```

Add any other environment variables required by the project. Refer to the environment example file if available.

**4. Set up the database**

Run the database migrations and seed the initial data using the project's configured scripts.

```bash
npx prisma migrate dev
npx prisma db seed
```

**5. Start the development server**

```bash
npm run dev
```

Open the following address in your browser:

http://localhost:3000

## Project Access

The application is also available through Google AI Studio:

[Open Prowider in AI Studio](https://ai.studio/apps/41f3a3ac-fef4-478c-803c-4c7519116ec6)

## Notes

- Keep API keys and database credentials private.
- Do not commit `.env.local` to GitHub.
- Make sure PostgreSQL is running before starting the application.
- Use the project's existing scripts and configuration when setting up the database.

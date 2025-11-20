# Vercel Deployment Guide

This guide explains how to deploy the USDA Food API to Vercel.

## Prerequisites

1. A Vercel account (sign up at https://vercel.com)
2. A USDA API key (get one at https://fdc.nal.usda.gov/api-guide.html)
3. Git repository (GitHub, GitLab, or Bitbucket)

## Environment Variables

Before deploying, you need to set up environment variables in Vercel:

### Required Environment Variables

- `USDA_API_KEY` - Your USDA Food Data Central API key

### Optional Environment Variables

- `NODE_ENV` - Automatically set to `production` by Vercel
- `PORT` - Not needed for Vercel (handled automatically)

## Deployment Steps

### Option 1: Deploy via Vercel Dashboard

1. **Push your code to Git**
   ```bash
   git add .
   git commit -m "Prepare for Vercel deployment"
   git push origin main
   ```

2. **Import Project in Vercel**
   - Go to https://vercel.com/new
   - Import your Git repository
   - Vercel will auto-detect the project settings

3. **Configure Environment Variables**
   - In the project settings, go to "Environment Variables"
   - Add `USDA_API_KEY` with your actual API key
   - Select all environments (Production, Preview, Development)

4. **Deploy**
   - Click "Deploy"
   - Vercel will build and deploy your API

### Option 2: Deploy via Vercel CLI

1. **Install Vercel CLI**
   ```bash
   npm i -g vercel
   ```

2. **Login to Vercel**
   ```bash
   vercel login
   ```

3. **Deploy**
   ```bash
   vercel
   ```

4. **Set Environment Variables**
   ```bash
   vercel env add USDA_API_KEY
   # Enter your API key when prompted
   ```

5. **Deploy to Production**
   ```bash
   vercel --prod
   ```

## Project Structure

```
.
├── api/
│   └── index.ts          # Vercel serverless function entry point
├── src/
│   └── index.ts          # Main Express app
├── vercel.json           # Vercel configuration
├── package.json
└── tsconfig.json
```

## How It Works

- `api/index.ts` exports the Express app as a serverless function
- `vercel.json` configures Vercel to route all requests to the serverless function
- The Express app automatically detects when running on Vercel and skips starting a local server

## Testing Locally

You can test the Vercel setup locally using:

```bash
vercel dev
```

This will start a local server that mimics Vercel's serverless environment.

## API Endpoints

Once deployed, your API will be available at:

- `https://your-project.vercel.app/` - Root endpoint
- `https://your-project.vercel.app/health` - Health check
- `https://your-project.vercel.app/foods?type=apple&limit=5` - Food search

## Troubleshooting

### Build Errors

- Ensure all dependencies are in `package.json`
- Check that TypeScript compiles: `npm run build`
- Verify `vercel.json` is correctly configured

### Runtime Errors

- Check environment variables are set in Vercel dashboard
- Verify `USDA_API_KEY` is correct
- Check Vercel function logs in the dashboard

### CORS Issues

- The CORS configuration allows all origins by default
- For production, consider restricting origins in `src/index.ts`

## Local Development

For local development (not on Vercel):

```bash
npm run dev
```

The app will start on `http://localhost:3000`

## Additional Resources

- [Vercel Documentation](https://vercel.com/docs)
- [Express on Vercel](https://vercel.com/docs/functions/serverless-functions/runtimes/node-js#using-express)
- [USDA API Guide](https://fdc.nal.usda.gov/api-guide.html)


{ pkgs, ... }:
{
  channel = "stable-24.05";
  
  # Environment variables for Vertex AI and Google Cloud
  env = {
    # Replace with your actual Vertex AI API key
    VERTEX_API_KEY = "your-vertex-api-key-here";
    # Replace with your Google Cloud project ID
    PROJECT_ID = "your-gcp-project-id-here";
    # Existing environment variables from earlier
    GOOGLE_APPLICATION_CREDENTIALS = "/home/user/dawati-app/firebase-service-account.json";
    SUPABASE_URL = "YOUR_SUPABASE_URL";
    SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_KEY";
    # Explicitly set the path to the Nix-provided Chromium browser for Playwright.
    # This path was found using 'which chromium-browser' and is the most reliable.
    PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = "/nix/store/wsdanhm606q4wzv2y98bxc5hpfbi3sap-idx-builtins/bin/chromium-browser";
  };

  # Install the necessary packages
  packages = [
    pkgs.nodejs_20
    pkgs.watchman
    pkgs.git
    pkgs.typescript
    pkgs.playwright # This package includes the browsers and all necessary dependencies.
  ];

  idx = {
    extensions = [
      "google.gemini-cli-vscode-ide-companion"
    ];

    workspace = {
      onCreate = {
        "install-root-deps" = "npm install";
        "install-app-deps" = "npm install --prefix untitled-folder-4";
        "install-tester-deps" = "npm install --prefix dawati-tester/dawati-tester";
        # "npx playwright install" is no longer needed as pkgs.playwright handles it.
      };
      
      onStart = {
        "start-testing" = "cd dawati-tester/dawati-tester && npm start";
      };
    };

    # Configure a web preview for your application.
    previews = {
      enable = true;
      previews = {
        web = {
          # Use the 'web' script from your package.json
          command = ["npm" "run" "web" "--" "--port" "$PORT"];
          # Set the working directory to your app's folder
          cwd = "untitled-folder-4";
          # Use the web preview manager
          manager = "web";
        };
      };
    };
  };
}

{ pkgs, ... }:
{
  channel = "stable-24.05";

  # Install the necessary packages
  packages = [
    pkgs.nodejs_20
    pkgs.watchman
    pkgs.git
    pkgs.typescript
    pkgs.playwright         # Provides the Playwright CLI
    pkgs.playwright-driver  # Provides browsers, driver, and all system dependencies
  ];

  env = {
    # Configure Playwright to use the browsers provided by Nix.
    PLAYWRIGHT_BROWSERS_PATH = "${pkgs.playwright-driver}/share/playwright";
  };

  idx = {
    extensions = [
      "google.gemini-cli-vscode-ide-companion"
    ];

    workspace = {
      # These commands run only when the workspace is first created.
      onCreate = {
        "install-root-deps" = "npm install";
        "install-app-deps" = "npm install --prefix untitled-folder-4";
        "install-tester-deps" = "npm install --prefix dawati-tester/dawati-tester";
      };
      
      # These commands run every time the workspace starts.
      onStart = {
        # Start the web server in the background for the E2E tests.
        "start-app-for-tests" = "cd untitled-folder-4 && npm run web -- --port 8081 &";
        # Start the testing service.
        "start-testing" = "cd dawati-tester/dawati-tester && npm start";
      };
    };

    # This preview is for the IDE's preview tab.
    previews = {
      enable = true;   # ← FIXED: semicolon, not comma
      previews = {
        web = {
          command = ["npm" "run" "web" "--" "--port" "$PORT"];
          cwd = "untitled-folder-4";
          manager = "web";
        };
      };
    };
  };
}

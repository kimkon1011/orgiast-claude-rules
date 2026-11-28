# Follow Instructions from Stdin Tool

This tool processes instructions provided via standard input (stdin) and executes common file operations based on those instructions.

## Usage

```bash
echo "your instructions" | node tools/follow-instructions-stdin.mjs
```

Or pipe from a file:
```bash
cat instructions.txt | node tools/follow-instructions-stdin.mjs
```

## Supported Instruction Formats

1. **Create file with content:**
   ```
   Create a file called example.txt with content 'Hello World'
   ```

2. **Write to file:**
   ```
   Write 'Hello World' to 'example.txt'
   ```

3. **Echo to file:**
   ```
   echo 'Hello World' > example.txt
   ```

4. **Save as:**
   ```
   Save 'Hello World' as 'example.txt'
   ```

## Behavior

- If no recognizable commands are found, the entire input is saved to `instructions.txt`
- All file operations are restricted to the current working directory for security
- Filenames are sanitized to prevent directory traversal attacks
- Missing directories are created automatically

## Examples

```bash
# Create a file with specific content
echo "Create a file hello.txt with content 'Hello, World!'" | node tools/follow-instructions-stdin.mjs

# Write content to a file
echo "Write 'Sample content' to 'sample.txt'" | node tools/follow-instructions-stdin.mjs

# Echo content to a file
echo "echo 'Echo content' > echo.txt" | node tools/follow-instructions-stdin.mjs
```
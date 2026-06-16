import sys
from PIL import Image

if len(sys.argv) < 3:
    print("Usage: python convert_icon.py <input.png> <output.ico>")
    sys.exit(1)

input_path = sys.argv[1]
output_path = sys.argv[2]

try:
    img = Image.open(input_path)
    img.save(output_path, format='ICO', sizes=[(256, 256), (128, 128), (64, 64), (32, 32), (16, 16)])
    print(f"Successfully converted {input_path} to {output_path}")
except Exception as e:
    print(f"Error: {e}")

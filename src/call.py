import os
import json
from pathlib import Path
from tempfile import mkdtemp
import argparse
from preprocess import untag
from dotenv import load_dotenv
from anthropic import Anthropic
from openai import OpenAI
from google import genai
from tenacity import (
    retry,
    stop_after_attempt,
    wait_random_exponential,
)
from tqdm import tqdm

# Define a function to retry with exponential backoff
@retry(wait=wait_random_exponential(min=1, max=60), stop=stop_after_attempt(6))
def completion_with_backoff(**kwargs):
    global client, selected_model
    if 'claude' in selected_model:
        return client.messages.create(**kwargs)  # Anthropic
    elif 'gpt' in selected_model:
        return client.chat.completions.create(**kwargs)  # OpenAI
    elif 'gemini' in selected_model:
        return client.models.generate_content(**kwargs)  # Google Gemini
    else:
        raise ValueError(f'Unsupported model: {selected_model}')

def main():
    global client, selected_model

    # Parse command-line arguments
    parser = argparse.ArgumentParser(description='Process translations with specific translator and tag')
    parser.add_argument('--translator', required=True, choices=['behn', 'knight', 'glanvill'],
                        help='Translator to process (behn, knight, or glanvill)')
    parser.add_argument('--tag', required=True, choices=['SC', 'LS', 'RW', 'UP', 'NCE', 'IIM'],
                        help='Tag to process (SC, LS, RW, UP, NCE, or IIM)')
    parser.add_argument('--model', required=True, choices=['claude', 'gpt', 'gemini'],
                        help='Model to use (claude, gpt or gemini)')
    parser.add_argument('--test', action='store_true', help='Run in test mode with only 2 chunks')
    args = parser.parse_args()

    selected_model = args.model

    # Load environment variables
    load_dotenv(dotenv_path=os.path.join(os.path.dirname(__file__), '..', '.env'))

    model_id = os.getenv({'claude': 'ANTHROPIC_MODEL', 'gpt': 'OPENAI_MODEL',
                          'gemini': 'GEMINI_MODEL'}[selected_model])
    if not model_id:
        parser.error('Set the provider model ID in .env before making paid requests')

    if 'claude' in selected_model:
        api_key = os.getenv('ANTHROPIC_API_KEY')
        if not api_key:
            raise ValueError('"ANTHROPIC_API_KEY" not found. Please check your .env file.')
        client = Anthropic(api_key=api_key)

    elif 'gpt' in selected_model:
        api_key = os.getenv('OPENAI_API_KEY')
        if not api_key:
            raise ValueError('"OPENAI_API_KEY" not found. Please check your .env file.')
        client = OpenAI(api_key=api_key)

    elif 'gemini' in selected_model:
        api_key = os.getenv('GEMINI_API_KEY')
        if not api_key:
            raise ValueError('"GEMINI_API_KEY" not found. Please check your .env file.')
        client = genai.Client(api_key=api_key)

    else:
        raise ValueError(f'Unsupported model: {selected_model}')

    # Load prompts
    with open(f'prompts/user_prompt.txt', encoding='utf-8') as file:
        user_prompt_template = file.read()

    with open(f'prompts/system_prompt_{args.tag}.txt', 'r', encoding='utf-8') as file:
        system_prompt = file.read()

    with open(f'app/data/processed/{args.translator}_aligned.json', 'r', encoding='utf-8') as file:
        data = json.load(file)

    results = []
    mode = 'test' if args.test else 'full'
    parent = Path('runs') / mode / selected_model
    parent.mkdir(parents=True, exist_ok=True)
    run = Path(mkdtemp(prefix=f'{args.translator}_{args.tag}_', dir=parent))
    print(f'Writing {model_id} results to {run}')
    destination = run / f'{args.translator}_{args.tag}.json'


    chunks = [data['chunks'][5], data['chunks'][47]] if args.test else data['chunks']

    if args.test:
        print(f'Running in test mode with 2 chunks')

    for chunk in tqdm(chunks, desc=f'Processing {args.translator} with tag {args.tag}', unit='chunk'):
        user_prompt = user_prompt_template.replace('{SOURCE_FR}', untag(chunk['source_manual']))\
                                          .replace('{TARGET_EN_UNTAGGED}', untag(chunk['target_manual']))

        if 'claude' in selected_model:
            response = completion_with_backoff(
                model=model_id,
                max_tokens=4096,
                system=system_prompt,
                messages=[
                    {'role': 'user', 'content': user_prompt}
                ]
            )
            response_content = response.content[0].text

        elif 'gpt' in selected_model:
            response = completion_with_backoff(
                model=model_id,
                messages=[
                    {'role': 'system', 'content': system_prompt},
                    {'role': 'user', 'content': user_prompt}
                ]
            )
            response_content = response.choices[0].message.content

        elif 'gemini' in selected_model:
            response = completion_with_backoff(
                model=model_id,
                contents='\n\n'.join([system_prompt, user_prompt])
            )
            response_content = response.text

        try:
            content = (response_content or '').strip()
            if content.startswith('```json') and content.endswith('```'):
                content = content[7:-3]
            parsed = json.loads(content)
            source_segments, target_segments, explanations = arrays = [
                parsed[key] for key in ('source_segments', 'target_segments', 'explanations')]
            if any(not isinstance(a, list) or not all(isinstance(s, str) for s in a)
                   for a in arrays) or len(set(map(len, arrays))) != 1:
                raise ValueError('Expected three parallel lists of strings')
        except (ValueError, KeyError, TypeError) as error:
            (run / 'invalid-response.txt').write_text(response_content or '', encoding='utf-8')
            raise ValueError(f'Invalid response for chunk {chunk["chunk_id"]}') from error

        results.append({
            'chunk_id': chunk['chunk_id'],
            'source_ids': chunk['source_ids'],
            'target_ids': chunk['target_ids'],
            'source_manual': chunk['source_manual'],
            'target_manual': chunk['target_manual'],
            'source_segments': source_segments,
            'target_segments': target_segments,
            'explanations': explanations
        })

        snapshot = {'model': model_id, 'mode': mode, 'chunks': results}
        temporary = destination.with_suffix('.tmp')
        temporary.write_text(json.dumps(snapshot, indent=2), encoding='utf-8')
        temporary.replace(destination)

    print(f'Saved {len(results)} chunks to {destination}')


if __name__ == '__main__':
    main()

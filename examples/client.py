"""
Example FlagForge client implementation in Python

Each environment has two API keys:
- client key (ff_...): read and evaluate flags
- secret key (ffs_...): everything the client key can do, plus create/update/delete flags
"""

import requests
from typing import Dict, List, Optional, Any, Union

FlagValue = Union[bool, int, float, str]


class FlagForgeClient:
    def __init__(self, api_url: str, api_key: str):
        self.api_url = api_url.rstrip('/')
        self.api_key = api_key
        self.headers = {
            'Authorization': f'Bearer {api_key}',
            'Content-Type': 'application/json'
        }

    def evaluate(self, flag_key: str, context: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
        """
        Evaluate a flag for the given context.
        Returns the full response ({key, value, enabled, metadata}) or None on error.
        """
        try:
            response = requests.post(
                f'{self.api_url}/api/evaluate/{flag_key}',
                headers=self.headers,
                json=context or {}
            )

            if not response.ok:
                print(f'Failed to evaluate flag {flag_key}: {response.text}')
                return None

            return response.json()
        except Exception as e:
            print(f'Error evaluating flag {flag_key}: {e}')
            return None

    def is_enabled(self, flag_key: str, context: Optional[Dict[str, Any]] = None) -> bool:
        """
        Check if a feature flag is on for the given context (works for every flag type)
        """
        result = self.evaluate(flag_key, context)
        return result['enabled'] if result else False

    def get_value(self, flag_key: str, context: Optional[Dict[str, Any]] = None,
                  fallback: Optional[FlagValue] = None) -> Optional[FlagValue]:
        """
        Get the resolved, typed value of a flag (bool, number or str).
        Returns `fallback` if the flag can't be evaluated.
        """
        result = self.evaluate(flag_key, context)
        return result['value'] if result else fallback

    def evaluate_many(self, flag_keys: List[str], context: Optional[Dict[str, Any]] = None) -> Dict[str, FlagValue]:
        """
        Evaluate multiple flags at once.
        Returns a dict mapping each key to its typed value (missing flags -> False).
        """
        try:
            response = requests.post(
                f'{self.api_url}/api/evaluate',
                headers=self.headers,
                json={
                    'flags': flag_keys,
                    'context': context or {}
                }
            )

            if not response.ok:
                print(f'Failed to evaluate flags: {response.text}')
                return {}

            return response.json()
        except Exception as e:
            print(f'Error evaluating flags: {e}')
            return {}

    def create_flag(self, flag_data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """
        Create a new feature flag (requires the secret key).
        New flags always start disabled: enable them with update_flag.
        """
        try:
            response = requests.post(
                f'{self.api_url}/api/flags',
                headers=self.headers,
                json=flag_data
            )
            response.raise_for_status()
            return response.json()
        except Exception as e:
            print(f'Error creating flag: {e}')
            raise

    def update_flag(self, flag_key: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """
        Update an existing flag (requires the secret key)
        """
        try:
            response = requests.patch(
                f'{self.api_url}/api/flags/{flag_key}',
                headers=self.headers,
                json=updates
            )
            response.raise_for_status()
            return response.json()
        except Exception as e:
            print(f'Error updating flag: {e}')
            raise

    def get_flag(self, flag_key: str) -> Optional[Dict[str, Any]]:
        """
        Get a specific flag
        """
        try:
            response = requests.get(
                f'{self.api_url}/api/flags/{flag_key}',
                headers=self.headers
            )

            if not response.ok:
                return None

            return response.json()
        except Exception as e:
            print(f'Error getting flag: {e}')
            return None

    def get_all_flags(self) -> List[Dict[str, Any]]:
        """
        Get all flags in the current environment
        """
        try:
            response = requests.get(
                f'{self.api_url}/api/flags',
                headers=self.headers
            )
            response.raise_for_status()
            return response.json()
        except Exception as e:
            print(f'Error getting flags: {e}')
            return []


# Usage example
def main():
    api_url = 'http://localhost:3000'
    # Client key (read/evaluate) — safe to distribute to apps/services
    client = FlagForgeClient(api_url, 'ff_xxxxxxxxxxxxxxxxxx')
    # Secret key (writes) — keep it in trusted backends only
    admin = FlagForgeClient(api_url, 'ffs_xxxxxxxxxxxxxxxxxx')

    # Create a new flag (starts disabled)
    flag = admin.create_flag({
        'key': 'new-feature',
        'name': 'New Feature',
        'description': 'Our awesome new feature'
    })
    print('Created flag:', flag)

    # Enable it
    admin.update_flag('new-feature', {'enabled': True})

    # Check if feature is enabled for a user
    enabled = client.is_enabled('new-feature', {
        'userId': 'user-123',
        'attributes': {
            'plan': 'premium',
            'region': 'us-west'
        }
    })
    print('Is enabled:', enabled)

    # number/string flags: read the typed value (created with its type in the web UI)
    max_items = client.get_value('cart-max-items', {'userId': 'user-123'}, fallback=10)
    print('Cart max items:', max_items)

    # Evaluate multiple flags at once
    results = client.evaluate_many(
        ['new-feature', 'beta-feature', 'experimental'],
        {
            'userId': 'user-123',
            'attributes': {'plan': 'premium'}
        }
    )
    print('Batch results:', results)

    # Update a flag (enable percentage rollout)
    admin.update_flag('new-feature', {
        'rollout': {'percentage': 50}
    })
    print('Updated flag with 50% rollout')

    # Get all flags
    all_flags = client.get_all_flags()
    print('All flags:', all_flags)


if __name__ == '__main__':
    main()

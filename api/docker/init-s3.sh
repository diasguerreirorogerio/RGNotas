#!/bin/bash
set -e

# Create the rgnotas-nfse S3 bucket using awslocal (LocalStack's AWS CLI wrapper)
awslocal s3 mb s3://rgnotas-nfse

echo "LocalStack S3 bucket 'rgnotas-nfse' created successfully"

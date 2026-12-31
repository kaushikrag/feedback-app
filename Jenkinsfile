// CI/CD pipeline: build on the Jenkins EC2, deploy to the app EC2 over SSH.
//
// Required Jenkins setup (see DEPLOYMENT_GUIDE.md):
//   - Plugins: Git, GitHub, Pipeline, SSH Agent
//   - Credential "app-server-ssh" (SSH Username with private key, user "ubuntu")
//   - Global environment variable APP_HOST = private IP of the app EC2
pipeline {
    agent any

    triggers {
        // Fires when GitHub sends a push webhook to /github-webhook/
        githubPush()
    }

    options {
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    environment {
        APP_USER = 'ubuntu'
        SSH_OPTS = '-o StrictHostKeyChecking=accept-new'
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Backend: install & check') {
            steps {
                dir('backend') {
                    sh 'npm ci'
                    // Catch syntax errors before anything reaches the server.
                    sh "find src -name '*.js' -print0 | xargs -0 -n1 node --check"
                }
            }
        }

        stage('Frontend: build') {
            steps {
                dir('frontend') {
                    sh 'npm ci'
                    sh 'npm run build'
                }
            }
        }

        stage('Package') {
            steps {
                sh '''
                    rm -rf package release.tar.gz
                    mkdir -p package/backend
                    cp -r frontend/dist package/frontend
                    cp -r backend/src backend/db backend/package.json backend/package-lock.json \
                          backend/ecosystem.config.js package/backend/
                    tar -czf release.tar.gz -C package .
                '''
                archiveArtifacts artifacts: 'release.tar.gz', fingerprint: true
            }
        }

        // Only main is built: the job's "Branch Specifier" is */main.
        stage('Deploy') {
            steps {
                script {
                    if (!env.APP_HOST?.trim()) {
                        error 'APP_HOST is not set. Add it under Manage Jenkins > System > Global properties.'
                    }
                }
                sshagent(credentials: ['app-server-ssh']) {
                    sh '''
                        scp $SSH_OPTS release.tar.gz "$APP_USER@$APP_HOST:/tmp/feedback-$BUILD_NUMBER.tar.gz"
                        ssh $SSH_OPTS "$APP_USER@$APP_HOST" "bash -s -- $BUILD_NUMBER" < deploy/deploy.sh
                    '''
                }
            }
        }
    }

    post {
        success {
            echo "Deployed build #${env.BUILD_NUMBER} to ${env.APP_HOST}"
        }
        failure {
            echo 'Pipeline failed. Check the stage logs above (see Troubleshooting in DEPLOYMENT_GUIDE.md).'
        }
        always {
            sh 'rm -rf package'
        }
    }
}
